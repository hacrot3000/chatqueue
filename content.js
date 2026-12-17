(() => {
  if (window.__CQS_CHATGPT_QUEUE_SENDER_LOADED__) return;
  window.__CQS_CHATGPT_QUEUE_SENDER_LOADED__ = true;

  const tr = globalThis.CQS_I18N?.t || ((zhTW, _en, values = {}) => String(zhTW ?? "").replace(/\{([A-Za-z0-9_]+)\}/g, (match, key) => values?.[key] ?? match));

  const QUEUE_SETTINGS = globalThis.CQS_QUEUE_SETTINGS;
  const ownedUi = new WeakSet();
  const getOwnedUi = id => QUEUE_SETTINGS.getOwnedElement(document, id, ownedUi);
  const SCHEDULE_LONG_PRESS_MS = 700;
  const SCHEDULE_MIN_LEAD_MS = 5000;
  const LEGACY_STORE_KEY = "cqs_queue_sender_state_v4";
  const STORE_PREFIX = "cqs_queue_sender_state_v5:";
  const NOTIFICATION_SETTINGS_KEY = "cqs_notification_settings_v1";
  const SCHEDULE_STORAGE_KEY = "cqs_scheduled_messages_v1";
  const QUEUE_DIAGNOSTIC_KEY = "cqs_queue_diagnostics_v1";
  const DEFAULT_NOTIFICATION_SETTINGS = Object.freeze({
    enabled: false,
    desktop: true,
    sound: true,
    onlyWhenHidden: true,
  });
  const SPLIT_RE = /\n\s*---+\s*\n/g;
  const firefoxApi = globalThis.browser || null;
  const chromeApi = globalThis.chrome || null;
  const isChromiumBuild=Boolean(chromeApi?.runtime?.getManifest?.()?.background?.service_worker);

  const state = {
    queue: [],
    queueStartAt: 0,
    newConversationMessage: "",
    autoStopEnabled: false,
    useCurrentModel: false,
    autoStopSaving: false,
    managerTab: "queue",
    rolloverId: "",
    rolloverJournal: null,
    rolloverRecovering: false,
    rolloverBlock: "",
    rolloverNavigationAt: 0,
    rolloverNavigationAttempts: 0,
    rolloverRetryAt: 0,
    rolloverWatchdog: null,
    bootstrapRetry: null,
    acceptedResponseRetry: null,
    rolloverDraft: null,
    rolloverTransfer: null,
    standaloneRolloverConfirmed: false,
    rolloverDraftCheckAt: 0,
    rolloverDraftNotice: "",
    reloadRecoveryCandidate: null,
    reloadRecoveryStage: "idle",
    rolloverBlankPath: "",
    rolloverBlankSince: 0,
    queueLimitRevision: 0,
    queueLimitLoaded: false,
    queueStartEditing: false,
    maxQueue: QUEUE_SETTINGS.defaultLimit,
    running: false,
    abort: false,
    lastError: "",
    lastFailureCode: "",
    managerOpen: false,
    managerDirty: true,
    queueMessageEditor: null,
    toastTimer: null,
    lastUndo: null,
    runTotal: 0,
    runDone: 0,
    autoRunArmed: false,
    pausedReason: "",
    notificationSettings: { ...DEFAULT_NOTIFICATION_SETTINGS },
    audioContext: null,
    lastCompletionNoticeKey: "",
    lastCompletionNoticeAt: 0,
    initialized: false,
    tabId: -1,
    scopeKey: "",
    scopePath: location.pathname,
    scopeSwitching: false,
    leaseTransferInFlight: false,
    draftMigrationStage: "idle",
    runStage: "idle",
    runStopCause: "",
    runPromise: null,
    activeRunScope: "",
    leaseToken: "",
    leaseScope: "",
    leaseExpiresAt: 0,
    leaseFailure: "",
    leaseFailureCount: 0,
    lastLeaseAttempt: null,
    lastLeaseAttemptScope: "",
    leaseRetryAt: 0,
    leaseRetryTimer: null,
    leaseRenewTimer: null,
    leaseRenewMisses: 0,
    leaseInterrupted: false,
    userStopped: false,
    pendingPersist: Promise.resolve(true),
    storageFault: false,
    scheduledSendActive: false,
    schedulePanelOpen: false,
    scheduleLongPressTimer: null,
    scheduleLongPressTriggered: false,
    scheduleDraftSource: "",
    scheduleItems: [],
    dictationFinalizing: false,
    queueWaitReason: "",
    queueWaitPhase: "",
    queueWaitSince: 0,
    queueWaitCaptured: false,
    lastQueueDiagnostic: null,
    responseMonitor: {
      initialized: false,
      path: location.pathname,
      lastUserCount: 0,
      lastUserKey: "",
      lastUserTurnOrder: null,
      seenUserKeys: new Set(),
      seenUserTurnOrders: new Set(),
      lastAssistantCount: 0,
      lastAssistantKey: "",
      lastAssistantSignature: "",
      pendingUser: false,
      pendingUserAt: 0,
      active: false,
      activitySeen: false,
      assistantSeen: false,
      stableIdleTicks: 0,
      cycleStartedAt: 0,
      lastAssistantChangeAt: 0,
      lastCompletedAt: 0,
    },
  };

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function uid() {
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function getConversationId(pathname = location.pathname) {
    const match = String(pathname || "").match(/(?:^|\/)c\/([A-Za-z0-9_-]{8,})(?:\/|$)/);
    return match?.[1] || "";
  }

  function getScopeKeyForLocation() {
    const conversationId = getConversationId();
    if (conversationId) return `conversation:${conversationId}`;
    // Unknown tab identity must never become a shared draft storage key.
    return Number.isInteger(state.tabId) && state.tabId >= 0 ? `draft-tab:${state.tabId}` : "";
  }

  function getScopedStorageKey(scopeKey = state.scopeKey) {
    return `${STORE_PREFIX}${encodeURIComponent(String(scopeKey || "unbound"))}`;
  }

  function isDraftScope(scopeKey) {
    return String(scopeKey || "").startsWith("draft-tab:");
  }

  function isConversationScope(scopeKey) {
    return String(scopeKey || "").startsWith("conversation:");
  }

  // Never put queued prompts in website-owned storage. A storage failure
  // is fail-closed for this tab until reload; keep unsaved queue in memory.
  function storageFailure() {
    if (state.storageFault) return;
    state.storageFault = true;
    state.autoRunArmed = false;
    state.pausedReason = "error";
    state.lastFailureCode = "storage-unavailable";
    state.lastError = tr("擴充功能儲存失敗，已暫停佇列。請先複製未儲存訊息，再重新載入。", "Extension storage failed. Queue paused. Copy any unsaved messages before reloading.");
    console.error("[CQS] extension storage unavailable");
    showToast(state.lastError, { duration: 10000 });
  }

  async function storageReadKey(key) {
    try {
      if (firefoxApi?.storage?.local) {
        const result = await firefoxApi.storage.local.get(key);
        return result?.[key] || {};
      }
      if (chromeApi?.storage?.local) {
        return await new Promise((resolve, reject) => {
          chromeApi.storage.local.get(key, (result) => {
            if (chromeApi.runtime.lastError) reject(new Error("Storage read failed"));
            else resolve(result?.[key] || {});
          });
        });
      }
    } catch (_) {}
    storageFailure();
    return null;
  }

  async function storageWriteKey(key, value) {
    try {
      if (firefoxApi?.storage?.local) {
        await firefoxApi.storage.local.set({ [key]: value });
        return true;
      }
      if (chromeApi?.storage?.local) {
        await new Promise((resolve, reject) => chromeApi.storage.local.set({ [key]: value }, () => {
          if (chromeApi.runtime.lastError) reject(new Error("Storage write failed"));
          else resolve();
        }));
        return true;
      }
    } catch (_) {}
    storageFailure();
    return false;
  }

  async function storageRemoveKey(key) {
    try {
      if (firefoxApi?.storage?.local?.remove) {
        await firefoxApi.storage.local.remove(key);
        return true;
      }
      if (chromeApi?.storage?.local?.remove) {
        await new Promise((resolve, reject) => chromeApi.storage.local.remove(key, () => {
          if (chromeApi.runtime.lastError) reject(new Error("Storage removal failed"));
          else resolve();
        }));
        return true;
      }
    } catch (_) {}
    storageFailure();
    return false;
  }

  async function storageGet(scopeKey = state.scopeKey) {
    return storageReadKey(getScopedStorageKey(scopeKey));
  }

  async function notificationSettingsGet() {
    try {
      if (firefoxApi?.storage?.local) {
        const result = await firefoxApi.storage.local.get(NOTIFICATION_SETTINGS_KEY);
        return {
          ...DEFAULT_NOTIFICATION_SETTINGS,
          ...(result?.[NOTIFICATION_SETTINGS_KEY] || {}),
        };
      }
    } catch (_) {}

    try {
      if (chromeApi?.storage?.local) {
        const result = await new Promise((resolve) => {
          chromeApi.storage.local.get(NOTIFICATION_SETTINGS_KEY, resolve);
        });
        return {
          ...DEFAULT_NOTIFICATION_SETTINGS,
          ...(result?.[NOTIFICATION_SETTINGS_KEY] || {}),
        };
      }
    } catch (_) {}

    return { ...DEFAULT_NOTIFICATION_SETTINGS };
  }

  function sendExtensionMessage(message) {
    try {
      if (firefoxApi?.runtime?.sendMessage) {
        return Promise.resolve(firefoxApi.runtime.sendMessage(message)).catch(() => undefined);
      }
    } catch (_) {}

    try {
      if (chromeApi?.runtime?.sendMessage) {
        return new Promise((resolve) => {
          chromeApi.runtime.sendMessage(message, (response) => resolve(response));
        });
      }
    } catch (_) {}

    return Promise.resolve(undefined);
  }

  function getExtensionUrl(path) {
    try {
      if (firefoxApi?.runtime?.getURL) return firefoxApi.runtime.getURL(path);
      if (chromeApi?.runtime?.getURL) return chromeApi.runtime.getURL(path);
    } catch (_) {}
    return "";
  }

  async function initializeTabContext() {
    for(let attempt=0;attempt<4;attempt++) {
      const response=await sendExtensionMessage({type:"CQS_GET_TAB_CONTEXT"});
      if(Number.isInteger(response?.tabId) && response.tabId>=0) {
        state.tabId=response.tabId;
        return true;
      }
      if(attempt<3) await wait(300*(attempt+1));
    }
    state.tabId=-1;
    return false;
  }

  async function claimLegacyQueueForCurrentScope() {
    const storageKey = getScopedStorageKey(state.scopeKey);
    const response = await sendExtensionMessage({
      type: "CQS_CLAIM_LEGACY_QUEUE",
      scopeKey: state.scopeKey,
      storageKey,
      legacyStorageKey: LEGACY_STORE_KEY,
    });
    return Boolean(response?.migrated);
  }

  function stopLeaseRenewal() {
    if (state.leaseRenewTimer) clearInterval(state.leaseRenewTimer);
    state.leaseRenewTimer = null;
  }

  function normalizeLeaseFailure(value) {
    return ["background-unavailable","runtime-disconnected","lease-storage-unavailable","lease-migration-wait","owned-by-another-tab","invalid-context","lease-lost","target-owned","lease-invalid-reply","lease-timeout"].includes(value) ? value : "lease-invalid-reply";
  }

  async function sendLeaseMessage(message) {
    let timer;
    const failure = reason => ({ok:false,reason,retryAfterMs:3000});
    try {
      const request = firefoxApi?.runtime?.sendMessage
        ? Promise.resolve(firefoxApi.runtime.sendMessage(message))
        : chromeApi?.runtime?.sendMessage
          ? new Promise((resolve,reject) => chromeApi.runtime.sendMessage(message,response => {
            if (chromeApi.runtime.lastError) reject(new Error("runtime-disconnected"));
            else resolve(response);
          }))
          : Promise.resolve(failure("runtime-disconnected"));
      const response = await Promise.race([request,new Promise(resolve => {
        timer=setTimeout(()=>resolve(failure("lease-timeout")),5000);
      })]);
      if (!response || typeof response.ok !== "boolean") return failure("background-unavailable");
      return response;
    } catch (_) {
      return failure("runtime-disconnected");
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function markLeaseInterrupted(reason) {
    state.leaseFailure=normalizeLeaseFailure(reason);
    state.leaseInterrupted=true;
    state.abort=true;
  }

  function leaseAttemptSummary(response,scopeKey,reason="") {
    const ownerState=["open-same-scope","open-other-route","open-route-unknown","unknown","closed"].includes(response.ownerState)?response.ownerState:"";
    return {ok:!reason,reason,scopeKind:isDraftScope(scopeKey)?"draft":"conversation",
      ownerTabId:Number.isInteger(response.ownerTabId)&&response.ownerTabId>=0?response.ownerTabId:null,
      ownerState,ownerRemainingMs:Number.isFinite(response.ownerRemainingMs)?Math.max(0,Math.min(180000,response.ownerRemainingMs)):null,
      recoveredClosedOwner:response.recoveredClosedOwner===true,atMs:Date.now()};
  }

  function leaseFailureMessage(lease) {
    const reason=normalizeLeaseFailure(lease?.reason);
    if(reason==="owned-by-another-tab") {
      const id=Number.isInteger(lease.ownerTabId)?" (tab ID "+lease.ownerTabId+")":"";
      const seconds=Number.isFinite(lease.ownerRemainingMs)?" Lock expires in about "+Math.ceil(lease.ownerRemainingMs/1000)+"s unless renewed.":"";
      const relation=lease.ownerState==="open-other-route"?" The owner is currently on a different route; a continuation transfer may be holding this lock.":"";
      return "Another tab holds this conversation lock"+id+"."+relation+seconds+" Queue preserved.";
    }
    if(["runtime-disconnected","background-unavailable"].includes(reason)) return "Extension background is disconnected ["+reason+"]. Reload this ChatGPT tab after updating the extension; queue preserved.";
    return "Queue lock unavailable ["+reason+"]. Retry when available; queue preserved.";
  }

  async function acquireQueueLease(scopeKey) {
    const response = await sendLeaseMessage({type:"CQS_QUEUE_LEASE_ACQUIRE",scopeKey});
    if (response.ok !== true || typeof response.token !== "string" || !response.token
      || !Number.isFinite(response.expiresAt) || response.expiresAt <= Date.now()) {
      const reason=normalizeLeaseFailure(response.ok === true ? "lease-invalid-reply" : response.reason);
      const prior=state.lastLeaseAttempt;
      const attempt=leaseAttemptSummary(response,scopeKey,reason);
      const capture=!prior||prior.ok||prior.reason!==reason||prior.ownerTabId!==attempt.ownerTabId||prior.ownerState!==attempt.ownerState
        ||state.lastLeaseAttemptScope!==scopeKey||Date.now()-(prior.capturedAtMs||0)>=30000;
      attempt.capturedAtMs=capture?Date.now():prior.capturedAtMs;
      state.lastLeaseAttempt=attempt;state.lastLeaseAttemptScope=scopeKey;
      if(capture) captureQueueDiagnostic("queue-lock-acquire-failed",reason,"acquire-lease");
      return {ok:false,reason,ownerTabId:attempt.ownerTabId,ownerState:attempt.ownerState,ownerRemainingMs:attempt.ownerRemainingMs,
        retryAfterMs:Math.max(1000,Math.min(60000,Number(response.retryAfterMs)||3000))};
    }
    state.lastLeaseAttempt=leaseAttemptSummary(response,scopeKey);state.lastLeaseAttemptScope=scopeKey;
    stopLeaseRenewal();
    state.leaseToken=response.token;
    state.leaseScope=scopeKey;
    state.leaseExpiresAt=response.expiresAt;
    state.leaseRenewMisses=0;
    state.leaseInterrupted=false;
    state.leaseFailure="";
    state.leaseFailureCount=0;
    state.leaseRetryAt=0;
    if (state.leaseRetryTimer) clearTimeout(state.leaseRetryTimer);
    state.leaseRetryTimer=null;
    let renewing=false;
    state.leaseRenewTimer=setInterval(async ()=>{
      if (renewing || state.leaseTransferInFlight || !state.leaseToken || !state.leaseScope) return;
      renewing=true;
      const token=state.leaseToken, scope=state.leaseScope;
      try {
        const renewed=await sendLeaseMessage({type:"CQS_QUEUE_LEASE_RENEW",scopeKey:scope,token});
        if (state.leaseTransferInFlight || state.leaseToken!==token || state.leaseScope!==scope) return;
        if (renewed.ok === true && Number.isFinite(renewed.expiresAt) && renewed.expiresAt>Date.now()) {
          state.leaseExpiresAt=Math.max(state.leaseExpiresAt,renewed.expiresAt);
          state.leaseRenewMisses=0;
          if (!state.abort) state.leaseFailure="";
        } else {
          state.leaseRenewMisses++;
          state.leaseFailure=normalizeLeaseFailure(renewed.reason);
          if (renewed.reason==="lease-lost" || state.leaseRenewMisses>=2 || state.leaseExpiresAt<=Date.now()) markLeaseInterrupted(renewed.reason || "lease-lost");
        }
      } finally { renewing=false; }
    },10000);
    return {ok:true};
  }

  async function ensureQueueLeaseBeforeSend(scopeKey) {
    const token=state.leaseToken;
    if (!token || state.leaseScope!==scopeKey || state.leaseExpiresAt<=Date.now()) {
      markLeaseInterrupted("lease-lost");
      throw new Error("Queue lease lost before submission");
    }
    const renewed=await sendLeaseMessage({type:"CQS_QUEUE_LEASE_RENEW",scopeKey,token});
    if (renewed.ok!==true || !Number.isFinite(renewed.expiresAt) || renewed.expiresAt<=Date.now()
      || state.leaseToken!==token || state.leaseScope!==scopeKey || getScopeKeyForLocation()!==scopeKey) {
      markLeaseInterrupted(renewed.reason || "lease-lost");
      throw new Error("Queue lease lost before submission");
    }
    state.leaseExpiresAt=Math.max(state.leaseExpiresAt,renewed.expiresAt);
  }

  async function releaseQueueLease(scopeKey = state.activeRunScope) {
    if (!scopeKey || state.leaseScope!==scopeKey) return;
    stopLeaseRenewal();
    const token=state.leaseToken;
    state.leaseToken="";
    state.leaseScope="";
    state.leaseExpiresAt=0;
    state.leaseRenewMisses=0;
    if (token) await sendLeaseMessage({type:"CQS_QUEUE_LEASE_RELEASE",scopeKey,token});
  }

  async function transferQueueLease(fromScopeKey,toScopeKey,snapshot) {
    if (!state.leaseToken || state.leaseScope!==fromScopeKey) {markLeaseInterrupted("lease-lost");return false;}
    const token=state.leaseToken;
    state.leaseTransferInFlight=true;
    try {
      const response=await sendLeaseMessage({type:"CQS_QUEUE_LEASE_TRANSFER",fromScopeKey,toScopeKey,token,snapshot});
      if (response.ok!==true || !Number.isFinite(response.expiresAt) || response.expiresAt<=Date.now() || state.leaseToken!==token) {
        markLeaseInterrupted(response.reason || "lease-lost");
        return false;
      }
      state.leaseScope=toScopeKey;
      state.leaseExpiresAt=response.expiresAt;
      state.leaseRenewMisses=0;
      return true;
    } finally {state.leaseTransferInFlight=false;}
  }

  function normalizeRepeatRemaining(value) {
    // Persist a JSON-safe sentinel; Infinity is only used for display math.
    if (value==="unlimited") return "unlimited";
    return Number.isSafeInteger(value) && value >= 1 ? Math.min(1000,value) : 1;
  }

  function queueRemainingSends(queue) {
    return queue.reduce((sum,item)=>{
      const remaining=item.kind==="rollover"?1:normalizeRepeatRemaining(item.repeatRemaining);
      return sum+(remaining==="unlimited"?Infinity:remaining);
    },0);
  }

  function formatSendCount(value) {
    return value===Infinity?"∞":String(value);
  }

  // Count includes the current attempt while awaiting its response.
  function consumeCompletedRepeat(queue,id) {
    const index=queue.findIndex(item=>item.id===id);
    if (index<0) return false;
    const item=queue[index];
    if(item.streamRecovery) {
      const recovery=item.streamRecovery;
      item.text=recovery.originalText;
      delete item.streamRecovery;delete item.responseRetry;
      // Recovering a previous response before the next queued prompt was
      // sent must not count as a repetition of that next prompt.
      if(recovery.beforeSend) {
        item.status="pending";item.submission=null;return true;
      }
    }
    const remaining=item.kind==="rollover"?1:normalizeRepeatRemaining(item.repeatRemaining);
    if (remaining===1) queue.splice(index,1);
    else {
      item.repeatRemaining=remaining==="unlimited"?"unlimited":remaining-1;
      item.waitStartedAt=0;
      item.status="pending";
      item.submission=null;
      delete item.responseRetry;
    }
    return true;
  }

  function serializeQueueState(value, scopeKey = state.scopeKey) {
    const normalizedScopeKey = String(scopeKey || "");
    return {
      schemaVersion: 5,
      scopeKey: normalizedScopeKey,
      conversationId: normalizedScopeKey.startsWith("conversation:") ? normalizedScopeKey.slice("conversation:".length) : "",
      savedPath: String(location.pathname || ""),
      pausedReason: ["stopped","error","condition-met"].includes(value.pausedReason) ? value.pausedReason : "",
      failureCode: safeFailureCode(value.lastFailureCode),
      queueStartAt: Number.isSafeInteger(value.queueStartAt) && value.queueStartAt > 0 ? value.queueStartAt : 0,
      newConversationMessage: String(value.newConversationMessage || "").slice(0, 20000),
      autoStopEnabled: value.autoStopEnabled === true,
      useCurrentModel: value.useCurrentModel === true,
      rolloverId: String(value.rolloverId || ""),
      rolloverLengthRecovery: value.rolloverId && value.rolloverLengthRecovery?.transactionId===value.rolloverId ? value.rolloverLengthRecovery : null,
      rolloverTransfer: value.rolloverTransfer?.sourceScope===normalizedScopeKey ? value.rolloverTransfer : null,
      standaloneRolloverConfirmed: value.standaloneRolloverConfirmed===true,
      rolloverDraft: value.rolloverDraft?.id && (normalizedScopeKey.startsWith("draft-tab:") || value.queue[0]?.kind==="rollover" && !value.rolloverDraft.acceptedUserKey) ? value.rolloverDraft : null,
      queue: value.queue.map(({ id, text, status, submission, kind, promptId, repeatRemaining, bootstrapPhase, bootstrapReceipt, responseRetry, streamRecovery, beforeSendReloadKey, waitStartedAt }) => ({
        id,
        text,
        repeatRemaining: kind === "rollover" ? 1 : normalizeRepeatRemaining(repeatRemaining),
        kind: kind === "handoff" || kind === "saved-prompt" || kind === "rollover" ? kind : "",
        promptId: kind === "saved-prompt" ? String(promptId || "") : "",
        ...(kind==="rollover" && ["ack","execute"].includes(bootstrapPhase) ? {bootstrapPhase,bootstrapReceipt:bootstrapReceipt||null} : {}),
        ...(responseRetry ? {responseRetry} : {}),
        ...(streamRecovery ? {streamRecovery} : {}),
        ...(beforeSendReloadKey && /^\d+:[0-9a-f]+$/.test(beforeSendReloadKey) ? {beforeSendReloadKey} : {}),
        waitStartedAt:Number(waitStartedAt)||0,
        status: status || "pending",
        submission: submission && typeof submission === "object"
          ? {
              userCountBefore: Number(submission.userCountBefore) || 0,
              assistantCountBefore: Number(submission.assistantCountBefore) || 0,
              userKeyBefore: typeof submission.userKeyBefore === "string" ? submission.userKeyBefore : null,
              knownUserKeyBefore: typeof submission.knownUserKeyBefore === "string" ? submission.knownUserKeyBefore : null,
              acceptedUserKey: typeof submission.acceptedUserKey === "string" ? submission.acceptedUserKey : "",
              assistantSignatureBefore: String(submission.assistantSignatureBefore || ""),
              scopeKey: String(submission.scopeKey || normalizedScopeKey),
              submittedAt: Number(submission.submittedAt) || 0,
              path: String(submission.path || ""),
              prepared: submission.prepared === true,
              missingResponseReloads: Number.isInteger(submission.missingResponseReloads) ? Math.max(0,Math.min(2,submission.missingResponseReloads)) : 0,
              missingResponseReloadAt: Number(submission.missingResponseReloadAt) || 0,
              tailRecoveryReloadAt: Number(submission.tailRecoveryReloadAt) || 0,
              watchdogStopAt: Number(submission.watchdogStopAt)||0,
            }
          : null,
      })),
    };
  }

  function storageSet(value, scopeKey = state.scopeKey) {
    const key = getScopedStorageKey(scopeKey);
    const safeValue = serializeQueueState(value, scopeKey);
    const guarded = (state.running && state.activeRunScope === scopeKey) || Boolean(state.leaseToken && state.leaseScope===scopeKey);
    const token = guarded ? state.leaseToken : "";
    state.pendingPersist = Promise.resolve(state.pendingPersist)
      .catch(() => undefined)
      .then(async () => {
        if (state.storageFault) return false;
        if (!guarded) return storageWriteKey(key,safeValue);
        if (!token || state.leaseToken!==token || state.leaseScope!==scopeKey) return false;
        if (state.leaseInterrupted || state.leaseExpiresAt<=Date.now()) {
          markLeaseInterrupted(state.leaseFailure || "lease-lost");
          return false;
        }
        const result=await sendLeaseMessage({type:"CQS_QUEUE_LEASE_SAVE",scopeKey,token,snapshot:safeValue});
        if (result.ok!==true) {
          if (state.leaseToken===token && state.leaseScope===scopeKey) markLeaseInterrupted(result.reason);
          return false;
        }
        return true;
      });
    return state.pendingPersist;
  }

  function applySavedQueueState(saved = {}) {
    state.pausedReason = ["stopped","error","condition-met"].includes(saved.pausedReason) ? saved.pausedReason : "";
    state.lastFailureCode = safeFailureCode(saved.failureCode);
    state.queueStartAt = Number.isSafeInteger(saved.queueStartAt) && saved.queueStartAt > 0 ? saved.queueStartAt : 0;
    state.newConversationMessage = String(saved.newConversationMessage || "").slice(0, 20000);
    state.autoStopEnabled = saved.autoStopEnabled === true;
    state.useCurrentModel = saved.useCurrentModel === true;
    state.rolloverId = String(saved.rolloverId || "");
    state.rolloverLengthRecovery=saved.rolloverLengthRecovery?.transactionId===state.rolloverId?saved.rolloverLengthRecovery:null;
    state.rolloverTransfer = saved.rolloverTransfer?.id && saved.rolloverTransfer.sourceScope===saved.scopeKey ? saved.rolloverTransfer : null;
    state.standaloneRolloverConfirmed=saved.standaloneRolloverConfirmed===true;
    state.rolloverDraft = saved.rolloverDraft?.id ? saved.rolloverDraft : null;
    if(saved.queue?.length && typeof state.reloadRecoveryCandidate!=="undefined") state.reloadRecoveryCandidate=null;
    state.queue = Array.isArray(saved.queue)
      ? saved.queue
          // The cap applies to new entries, never to existing saved messages.
          .map((item) => ({
            id: item.id || uid(),
            text: String(item.text || ""),
            repeatRemaining: item.kind === "rollover" ? 1 : normalizeRepeatRemaining(item.repeatRemaining),
            kind: item.kind === "handoff" || item.kind === "saved-prompt" || item.kind === "rollover" ? item.kind : "",
            promptId: item.kind === "saved-prompt" ? String(item.promptId || "") : "",
            ...(item.kind==="rollover" && ["ack","execute"].includes(item.bootstrapPhase) ? {bootstrapPhase:item.bootstrapPhase,bootstrapReceipt:item.bootstrapReceipt||null} : {}),
            ...(item.responseRetry ? {responseRetry:item.responseRetry} : {}),
            ...(item.streamRecovery ? {streamRecovery:item.streamRecovery} : {}),
            ...(typeof item.beforeSendReloadKey==="string" && /^\d+:[0-9a-f]+$/.test(item.beforeSendReloadKey) ? {beforeSendReloadKey:item.beforeSendReloadKey} : {}),
            waitStartedAt:Number(item.waitStartedAt)||0,
            status: item.status === "prepared" && item.submission?.prepared === true ? "prepared" : item.status === "awaiting-response" && item.submission ? "awaiting-response" : ["sending", "uncertain"].includes(item.status) ? "uncertain" : "pending",
            // Preserve pre-click provenance for an ambiguous first handoff.
            // Its uncertain status still forbids automatic replay.
            submission: (item.status === "awaiting-response" || (item.status === "prepared" && item.submission?.prepared === true)
              || ["sending","uncertain"].includes(item.status)) && item.submission ? item.submission : null,
          }))
          .filter((item) => item.text.trim())
      : [];
    if (state.queue.some(item => item.status === "uncertain")) state.pausedReason = "error";
    else if (state.pausedReason === "error" && state.lastFailureCode === "lease-lost" && !state.rolloverId && !state.userStopped) {
      // Recover the known 0.9.19–0.9.21 lease-only pause, not user stops or other errors.
      state.pausedReason = "";
      state.lastFailureCode = "";
    }
  }

  async function refreshQueueLimit() {
    const revision=++state.queueLimitRevision;
    try {
      const values=await QUEUE_SETTINGS.getStoredValues(firefoxApi || chromeApi,!firefoxApi);
      if (revision!==state.queueLimitRevision) return;
      const resolved=QUEUE_SETTINGS.readLimit(values,state.queueLimitLoaded?state.maxQueue:null);
      if (!QUEUE_SETTINGS.isValidLimit(resolved.limit)) return;
      state.maxQueue=resolved.limit;
      state.queueLimitLoaded=true;
    } catch (_) {
      // A transient settings read must not reset a known limit or stop a
      // queue that already owns its conversation lease.
    }
  }

  function draftSubmissionRouteMatches(snapshot,currentScope=getScopeKeyForLocation(),path=location.pathname) {
    if (!isDraftScope(snapshot?.scopeKey)||!isConversationScope(currentScope)) return false;
    const project=projectSegment(snapshot.path);
    if (project) return sameProject(project,projectFromConversationPath(path));
    // Ordinary, non-project new conversation.
    return snapshot.path==="/" && /^\/c\/[A-Za-z0-9_-]{8,}\/?$/.test(path);
  }

  async function migrateDraftScopeToConversation(oldScopeKey, newScopeKey) {
    await Promise.resolve(state.pendingPersist).catch(() => undefined);
    if (state.storageFault || state.scopeKey!==oldScopeKey || getScopeKeyForLocation()!==newScopeKey) return false;
    const path=location.pathname;
    const running=state.running && state.activeRunScope===oldScopeKey;
    if (running) {
      const head=state.queue[0];
      const accepted=head?.status==="awaiting-response" && acceptedSubmissionKey(head);
      if (!accepted || state.abort || state.leaseInterrupted) return false;
      head.submission.acceptedUserKey=accepted;
      // The route observer may be the first to see the accepted handoff.
      // Update the journal marker from that same verified native receipt.
      markVerifiedHandoff(state,head,accepted);
      // Persist the accepted identity under the old lease BEFORE taking a
      // snapshot. No sender or response waiter may advance during transfer.
      if (!(await storageSet(state,oldScopeKey))) {markLeaseInterrupted("lease-lost");return false;}
      if (state.abort || state.storageFault || getScopeKeyForLocation()!==newScopeKey || location.pathname!==path || acceptedSubmissionKey(head)!==accepted) return false;
      state.draftMigrationStage="transferring";
      const snapshot=serializeQueueState(state,newScopeKey);
      if (!(await transferQueueLease(oldScopeKey,newScopeKey,snapshot))) {
        state.draftMigrationStage="transfer-failed";
        return false;
      }
    } else {
      // Non-running draft migration still must not overwrite an existing
      // conversation queue or copy an accepted prompt into an unrelated chat.
      const target=await storageGet(newScopeKey);
      if (!target||state.storageFault||getScopeKeyForLocation()!==newScopeKey||state.scopeKey!==oldScopeKey
        ||target.queue?.length||target.newConversationMessage||target.autoStopEnabled===true||target.useCurrentModel===true||target.pausedReason==="condition-met"||target.queueStartAt||target.rolloverId||target.rolloverDraft?.id) return false;
      const head=state.queue[0];
      if(state.rolloverDraft?.id && (head?.status!=="awaiting-response" || !rolloverTargetPromptMatches(state,state.rolloverDraft,head) || !rolloverDraftMatchesConversation(state.rolloverDraft))) return false;
      if(head?.status==="awaiting-response") {
        const accepted=acceptedSubmissionKey(head);
        if(!accepted) return false;
        head.submission.acceptedUserKey=accepted;
        markVerifiedHandoff(state,head,accepted);
      }
      const snapshot=serializeQueueState(state,newScopeKey);
      if ((firefoxApi||chromeApi)?.storage?.local) {
        try {
          await (firefoxApi||chromeApi).storage.local.set({[getScopedStorageKey(newScopeKey)]:snapshot,[getScopedStorageKey(oldScopeKey)]:null});
        } catch (_) { storageFailure(); return false; }
      } else {
        if (!(await storageWriteKey(getScopedStorageKey(newScopeKey),snapshot))) return false;
        if (!(await storageRemoveKey(getScopedStorageKey(oldScopeKey)))) return false;
      }
    }
    if(state.queue[0]?.kind!=="rollover" || state.rolloverDraft?.acceptedUserKey) state.rolloverDraft = null;
    state.scopeKey = newScopeKey;
    state.scopePath = path;
    if (state.activeRunScope === oldScopeKey) state.activeRunScope = newScopeKey;
    state.draftMigrationStage="complete";
    resetResponseMonitor({ keepBusy: true, preserveCycle: true });
    markManagerDirty();
    renderUi();
    void refreshScheduledItems();
    return true;
  }

  async function switchQueueScopeIfNeeded() {
    if (!state.initialized || state.scopeSwitching || state.storageFault || state.queueStartEditing || state.rolloverRecovering) return;
    const nextScopeKey = getScopeKeyForLocation();
    if (!nextScopeKey || nextScopeKey === state.scopeKey) {
      state.scopePath = location.pathname;
      return;
    }

    // The first Send may change the URL while its durable submission receipt
    // is still being saved. Defer the observer until that receipt is ready.
    const draftTransition=!state.rolloverJournal?.id&&isDraftScope(state.scopeKey)&&isConversationScope(nextScopeKey);
    if (draftTransition && state.running && !state.abort && !state.leaseInterrupted) {
      const head=state.queue[0];
      if (head?.submission && draftSubmissionRouteMatches(head.submission,nextScopeKey)
        && (["sending","uncertain","prepared"].includes(head.status)
          || (head.status==="awaiting-response"&&!acceptedSubmissionKey(head)))) {
        state.draftMigrationStage="waiting-accepted-prompt";
        return;
      }
    }
    state.scopeSwitching = true;
    const previousScopeKey = state.scopeKey;
    if(state.schedulePanelOpen) closeSchedulePanel();
    const previousQueueCount = state.queue.length;
    try {
      const draftRouteBecameConversation = !state.rolloverJournal?.id && isDraftScope(previousScopeKey)
        && isConversationScope(nextScopeKey);
      if (draftRouteBecameConversation) {
        await sendExtensionMessage({
          type: "CQS_SCHEDULE_SCOPE_TRANSFER",
          fromScopeKey: previousScopeKey,
          toScopeKey: nextScopeKey,
        });
      }

      const draftBecameConversation = draftRouteBecameConversation && !state.leaseInterrupted
        && (state.running
          ? !state.abort && state.queue[0]?.status==="awaiting-response" && Boolean(acceptedSubmissionKey(state.queue[0]))
          : state.queue.length > 0 || rolloverDraftMatchesConversation(state.rolloverDraft));

      if (draftBecameConversation) {
        const moved=await migrateDraftScopeToConversation(previousScopeKey, nextScopeKey);
        if (moved || state.running) return;
        // If the target already contains data or the receipt cannot be
        // verified, retain the old draft instead of overwriting the target.
      }

      if (state.running) {
        if (!state.userStopped && !state.leaseInterrupted) state.runStopCause="state-changed";
        state.abort = true;
        try {
          await Promise.race([
            Promise.resolve(state.runPromise),
            wait(6000),
          ]);
        } catch (_) {}
      }

      await releaseQueueLease(previousScopeKey);
      await Promise.resolve(state.pendingPersist).catch(() => undefined);
      if (state.storageFault) return;
      // Same-document navigation is not the extension's location.assign
      // rollover. Detach a journal belonging to an unrelated conversation;
      // leave its durable source and journal intact for source recovery.
      const journal=state.tabId>=0?await readRolloverJournalForScope(nextScopeKey,false):null;
      const saved = await storageGet(nextScopeKey);
      if (!saved || getScopeKeyForLocation()!==nextScopeKey) return;
      state.rolloverJournal=journal;
      state.rolloverBlock="";

      state.scopeKey = nextScopeKey;
      state.rolloverWatchdog=null;
      state.bootstrapRetry=null;
      state.acceptedResponseRetry=null;
      state.reloadRecoveryCandidate=null;
      state.reloadRecoveryStage="idle";
      state.scopePath = location.pathname;
      if (state.leaseRetryTimer) clearTimeout(state.leaseRetryTimer);
      state.leaseRetryTimer=null;
      state.leaseRetryAt=0;
      state.leaseFailure="";
      state.leaseFailureCount=0;
      state.leaseInterrupted=false;
      state.userStopped=false;
      state.autoRunArmed = false;
      state.abort = false;
      state.running = false;
      state.activeRunScope = "";
      state.runTotal = 0;
      state.runDone = 0;
      state.lastUndo = null;
      state.lastError = "";

      applySavedQueueState(saved);
      await refreshQueueLimit();
      resetResponseMonitor({ keepBusy: true });
      markManagerDirty();
      renderUi();
      void refreshScheduledItems();

      if (previousQueueCount > 0 && state.rolloverJournal?.id) {
        showToast("Queue transfer pending. Original queue preserved; use Recover queue if needed.",{duration:5200});
      } else if (previousQueueCount > 0) {
        showToast(tr("原佇列已保留在原本的 ChatGPT 聊天室，不會在目前聊天室送出。", "The original queue was kept in its ChatGPT conversation and will not send in the current conversation."), { duration: 5200 });
      }
      if (state.queue.length && !state.pausedReason) setTimeout(requestAutoRun, 650);
    } finally {
      state.scopeSwitching = false;
    }
  }

  function isVisible(el) {
    if (!el || el.isConnected === false || el.closest?.("[hidden], [aria-hidden='true'], [inert]")) return false;
    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
  }

  function isDisabled(button) {
    return !button || button.disabled || button.getAttribute("aria-disabled") === "true" || button.dataset.cqsQueueButton === "1";
  }

  function isCqsUi(el) {
    return Boolean(el?.closest?.("[id^='cqs-'], [data-cqs-queue-button='1']"));
  }

  function getRunTotal() {
    if (!state.running) return queueRemainingSends(state.queue);
    return Math.max(state.runTotal || 0, state.runDone + queueRemainingSends(state.queue), 1);
  }

  function getRunCurrentIndex() {
    const total = getRunTotal();
    return Math.min(state.runDone + 1, total);
  }

  function byBottomMostVisible(selectors, root = document) {
    for (const selector of selectors) {
      let candidates = [];
      try {
        candidates = [...root.querySelectorAll(selector)];
      } catch (_) {}
      const match = candidates
        .filter((el) => !isCqsUi(el) && isVisible(el))
        .sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top)[0];
      if (match) return match;
    }
    return null;
  }

  function getComposerInput() {
    return byBottomMostVisible([
      "div[contenteditable='true'][data-composer-markdown]",
      "#prompt-textarea",
      "textarea[data-id='root']",
      "textarea[placeholder*='Message']",
      "textarea[placeholder*='Ask']",
      "textarea[placeholder*='訊息']",
      "textarea[placeholder*='詢問']",
      "div[contenteditable='true'][id='prompt-textarea']",
      "div[contenteditable='true'][aria-label*='Message']",
      "div[contenteditable='true'][aria-label*='Ask']",
      "div[contenteditable='true'][aria-label*='訊息']",
      "div[contenteditable='true'][aria-label*='詢問']",
      "[contenteditable='true']",
    ]);
  }

  function getSendButton(readyOnly = true) {
    const input = getComposerInput();
    if (!input) return null;
    // Prefer the native form containing this editor. A newly mounted
    // project draft may have no surface ancestor, or a sibling Send control.
    const root = input.closest?.("form[data-chatgpt-composer],form[data-thread-find-composer]") || getComposerContainer(input) || input.closest?.("form");
    if (!root) return null;
    const selectors = [
      "button[data-composer-send='true']",
      "button[data-composer-submit='true']",
      "button[data-testid='send-button']",
      "button[data-testid='composer-send-button']",
      "button[data-testid='composer-submit-button']",
      "button[aria-label='Send prompt']",
      "button[aria-label='Send message']",
      "button[aria-label*='Send']",
      "button[aria-label*='Submit']",
      "button[aria-label*='送出']",
      "button[aria-label*='提交']",
      "button[aria-label*='傳送']",
    ];
    const buttons = [];
    for (const selector of selectors) {
      try {
        buttons.push(...root.querySelectorAll(selector));
      } catch (_) {}
    }
    const eligible = btn => !isCqsUi(btn) && isVisible(btn)
      && !/(stop|dictat|record|voice|microphone)/i.test([btn.getAttribute("aria-label"), btn.getAttribute("data-testid")].join(" "))
      && !isAttachmentPreviewControl(btn);
    const unique = [...new Set(buttons)].filter(eligible)
      .sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top);
    if (unique.length) return readyOnly ? unique.find(btn=>!isDisabled(btn)) || null : unique[0];
    // Native form submit is a locale-independent fallback. Never select a
    // generic page button or guess among multiple submit controls.
    if (root.matches?.("form[data-chatgpt-composer],form[data-thread-find-composer]") && normalizeText(getComposerText())) {
      const submits=[...root.querySelectorAll("button[type='submit']")].filter(eligible);
      if (submits.length===1 && (!readyOnly || !isDisabled(submits[0]))) return submits[0];
    }
    return null;
  }

  const EXTRA_TURN_SELECTORS = "[data-message-role='user'],[data-message-role='assistant'],[data-author-role='user'],[data-author-role='assistant']";
  function getConversationTurns() {
    const turns = [];
    const selectors = [
      "[data-message-author-role='user']", "[data-message-author-role='assistant']",
      "[data-turn='user']", "[data-turn='assistant']",
      "[data-markdown-text-style='user-message']", "[data-markdown-text-style='assistant-message']",
      EXTRA_TURN_SELECTORS,
      "[data-accepted-prompt-id]",
    ];
    for (const element of document.querySelectorAll(selectors.join(","))) {
      if (isCqsUi(element) || !isVisible(element)) continue;
      const role = element.getAttribute("data-message-author-role")
        || element.getAttribute("data-turn")
        || element.getAttribute("data-message-role") || element.getAttribute("data-author-role")
        || (element.hasAttribute("data-accepted-prompt-id") || element.getAttribute("data-markdown-text-style") === "user-message" ? "user" : "assistant");
      if (role !== "user" && role !== "assistant") continue;
      const acceptedPrompt = role === "user" ? element.closest("[data-accepted-prompt-id]") : null;
      const node = acceptedPrompt || element.closest("[data-testid^='conversation-turn-'], article, [data-turn='user'], [data-turn='assistant']," + EXTRA_TURN_SELECTORS) || element;
      const existing = turns.find((turn) => turn.node === node && turn.role === role);
      if (existing) {
        if (element.hasAttribute("data-message-author-role")) existing.body = element;
      } else {
        turns.push({ node, body: element, role });
      }
    }
    return turns;
  }

  function getLatestUserTurn() {
    return getConversationTurns().filter((turn) => turn.role === "user").at(-1)?.node || null;
  }

  function getTurnOrder(turn) {
    const match = String(turn?.getAttribute?.("data-testid") || "").match(/^conversation-turn-(\d+)$/);
    return match ? Number(match[1]) : null;
  }

  function contentFingerprint(value) {
    const text = String(value || "");
    let hash = 2166136261;
    for (let index = 0; index < text.length; index += 1) {
      hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
    }
    return text.length + ":" + (hash >>> 0).toString(16);
  }

  function getTurnIdentity(turn, role) {
    if (!turn) return "";
    const body = turn.matches?.("[data-message-author-role='" + role + "']")
      ? turn
      : turn.querySelector?.("[data-message-author-role='" + role + "']") || turn;
    const id = body.getAttribute?.("data-message-id") || turn.getAttribute?.("data-turn-id")
      || turn.getAttribute?.("data-message-id") || turn.querySelector?.("[data-message-id]")?.getAttribute("data-message-id");
    const order = getTurnOrder(turn);
    const text = normalizeText(body.innerText || body.textContent || "");
    const modernKey = role === "user" ? turn.closest?.("[data-accepted-prompt-id]")?.getAttribute("data-accepted-prompt-id")
      : turn.closest?.("[data-turn-key]")?.getAttribute("data-turn-key");
    const identity = id ? "id:" + id : modernKey ? "virtual:" + contentFingerprint(modernKey) : order !== null ? "turn:" + order : "text:" + contentFingerprint(text);
    // Edited user messages start a new response too; assistant content is fingerprinted separately.
    return role + ":" + identity + (role === "user" && (id || modernKey) ? ":" + contentFingerprint(text) : "");
  }

  function isCurrentResponseElement(element) {
    if (!element || element.isConnected === false || isCqsUi(element)) return false;
    const owner = element.closest?.("[data-testid^='conversation-turn-'], article, [data-turn='user'], [data-turn='assistant']," + EXTRA_TURN_SELECTORS);
    if (!owner) return true;
    const user = getLatestUserTurn();
    const monitor = state.responseMonitor;
    if (monitor.initialized && monitor.lastUserKey && getTurnIdentity(user, "user") !== monitor.lastUserKey) {
      const order = getTurnOrder(owner);
      if (order !== null && monitor.lastUserTurnOrder !== null) return order > monitor.lastUserTurnOrder;
      return Boolean(monitor.lastAssistantKey && getTurnIdentity(owner, "assistant") === monitor.lastAssistantKey);
    }
    if (!user) return true;
    if (owner === user || user.contains(element)) return false;
    return Boolean(user.compareDocumentPosition(owner) & 4);
  }

  // New native transcript virtualization: a mounted final answer can be
  // historical when the viewport advertises more turns below it.
  function getConversationTailGap() {
    const user=getLatestUserTurn(),assistant=getLatestAssistantTurn();
    const selector="[data-virtualized-turns-below='true']";
    for(const turn of [user,assistant]) {
      const gap=turn?.closest?.(selector);
      if(gap && gap.isConnected!==false && !isCqsUi(gap) && isVisible(gap)
        && gap.closest?.("[data-rail-chat-transcript],[data-chatgpt-conversation-selection-target][data-thread-find-target]")) return gap;
    }
    return null;
  }

  // Only scroll the native transcript host that contains the stale mounted
  // turns. Never click a button, focus/activate a tab, or scroll the page.
  function getQueueTailScrollHost(gap) {
    const nativeHost=gap?.closest?.("[data-mcp-app-scroll-host='true'],[data-app-action-timeline-scroll]");
    const host=nativeHost || gap?.closest?.("[data-contain-pane-overscroll]");
    if(!host || host===document.body || host===document.documentElement
      || host.isConnected===false || isCqsUi(host) || !isVisible(host)) return null;
    for(let node=gap;node;node=node.parentElement) {
      const range=Number(node.scrollHeight)-Number(node.clientHeight);
      if(range>2 && (node===nativeHost || /^(?:auto|scroll|overlay)$/.test(window.getComputedStyle(node).overflowY))) return node;
      if(node===host) break;
    }
    return null;
  }

  // The repair does not change any durable queue state. The normal receipt
  // and completion checks still decide whether to send the next message.
  let queueTailRecovery=null;
  function recoverQueueTailView(now=Date.now()) {
    const scope=state.scopeKey,head=state.queue?.[0],path=location.pathname;
    if(!state.initialized || !head || !isConversationScope(scope) || scope!==getScopeKeyForLocation()
      || state.userStopped || state.abort || state.storageFault
      || state.scopeSwitching || state.leaseInterrupted || state.rolloverId || state.rolloverJournal?.id
      || state.rolloverRecovering || state.queueStartEditing || state.scheduledSendActive
      || state.queueMessageEditor || state.schedulePanelOpen || queueStartPending()) {
      queueTailRecovery=null;return false;
    }
    const active=state.running && state.activeRunScope===scope && state.leaseScope===scope
      && Boolean(state.leaseToken) && state.leaseExpiresAt>now && !state.pausedReason;
    const paused=!state.running && !state.runPromise && acceptedResponseRetryCandidate(state,scope,path);
    if(!active && !paused) {queueTailRecovery=null;return false;}
    const gap=getConversationTailGap();
    if(!gap) {queueTailRecovery=null;return false;}
    const focused=document.visibilityState==="visible" && document.hasFocus();
    // A visible but unfocused window needs the same recovery as a hidden
    // tab. In a focused tab preserve ordinary manual scrollback; recover
    // only an accepted queue turn stuck after send for at least 15 seconds.
    if(focused && !(active && head.status==="awaiting-response" && head.submission?.acceptedUserKey
      && state.queueWaitPhase==="after-send" && state.queueWaitReason==="conversation-view-not-current"
      && state.queueWaitSince>0 && now-state.queueWaitSince>=15000)) return false;
    // No side effects while user input, native approval, or an attachment
    // requires attention. A prepared owned text is left intact.
    if(manualPasteBlocksComposer() || isWorkComposer(getComposerInput())
      || (normalizeText(getComposerText()) && !ownsPreparedComposer(head))
      || [...document.querySelectorAll("[role='dialog'],[role='alertdialog'],[aria-modal='true']")].some(n=>isVisible(n)&&!isCqsUi(n))) {
      queueTailRecovery=null;return false;
    }
    const prior=queueTailRecovery;
    const same=prior?.scope===scope && prior?.path===path && prior?.id===head.id && prior?.submission===head.submission;
    const record=same?prior:{scope,path,id:head.id,submission:head.submission,since:now,at:0,attempts:0,nudged:false};
    queueTailRecovery=record;
    if(record.at && now-record.at<3000) return false;
    record.at=now;record.attempts++;
    const host=getQueueTailScrollHost(gap);
    const sameHost=record.host===host;
    record.host=host;
    if(!host) {record.status="no-scroll-host";return false;}
    const max=Math.max(0,host.scrollHeight-host.clientHeight);
    if(max<=2) {record.status="no-scroll-range";return false;}
    const atBottom=Math.abs(host.scrollTop-max)<=2;
    // If the old bottom did not remount the tail, alternate a deeper
    // viewport-sized nudge with bottom requests, not an endless 64px loop.
    const nudge=atBottom && sameHost && !record.nudged;
    const distance=record.attempts>=4?Math.max(64,Math.round(host.clientHeight*0.8)):64;
    record.nudged=nudge;
    record.before=host.scrollTop;record.max=max;
    host.scrollTop=nudge?Math.max(0,max-distance):max;
    record.after=host.scrollTop;
    record.status=record.after===record.before?"scroll-no-movement":nudge?"scroll-nudge":"scroll-bottom";
    return true;
  }

  // A stale DOM cannot prove an idle response. Reload only if the existing
  // same-origin conversation reader independently proves that the exact
  // accepted user ID has a finished terminal final response. Text alone
  // is insufficient (Unlimited can send identical prompts).
  function tailRecoveryTerminalProof(messages,submission,text) {
    if(!Array.isArray(messages) || !submission?.acceptedUserKey) return false;
    const userIndex=messages.findLastIndex(m=>m?.author?.role==="user"
      && !m.metadata?.is_hidden && !m.metadata?.is_visually_hidden_from_conversation && !m.metadata?.is_user_system_message);
    const user=messages[userIndex],final=messages.at(-1);
    if(!user || userIndex>=messages.length-1 || !user.id || user.content?.content_type!=="text"
      || user.content.parts?.length!==1 || typeof user.content.parts[0]!=="string"
      || user.metadata?.attachments?.length || normalizeText(user.content.parts[0])!==normalizeText(text)) return false;
    const hash=contentFingerprint(normalizeText(user.content.parts[0]));
    const key=submission.acceptedUserKey;
    if(key!=="user:id:"+user.id+":"+hash && key!=="user:virtual:"+contentFingerprint(user.id)+":"+hash) return false;
    return Boolean(final?.author?.role==="assistant" && final.end_turn===true && final.status==="finished_successfully"
      && (!final.channel || final.channel==="final") && (!final.recipient || final.recipient==="all")
      && !final.metadata?.is_hidden && !final.metadata?.is_visually_hidden_from_conversation);
  }

  async function maybeReloadStaleQueueTail(submission) {
    const record=queueTailRecovery,head=state.queue[0],scope=state.scopeKey,path=location.pathname,now=Date.now();
    const eligible=()=>Boolean(record && queueTailRecovery===record && record.scope===scope && record.path===path
      && record.submission===submission && record.id===head?.id && Date.now()-record.since>=120000
      && !timeoutRolloverReceipt(state,scope,path)
      && state.running && !state.abort && !state.userStopped && !state.pausedReason && !state.storageFault
      && !state.scopeSwitching && !state.leaseInterrupted && !state.leaseTransferInFlight
      && !state.rolloverId && !state.rolloverJournal?.id && !state.rolloverRecovering
      && !state.queueStartEditing && !state.scheduledSendActive && !state.queueMessageEditor && !state.schedulePanelOpen
      && !state.dictationFinalizing && !queueStartPending()
      && state.queue[0]===head && head.status==="awaiting-response" && head.submission===submission
      && submission?.acceptedUserKey && !submission.watchdogStopAt && acceptedCompletionRoute(submission,scope,path)
      && isConversationScope(scope) && getScopeKeyForLocation()===scope && location.pathname===path
      && state.activeRunScope===scope && state.leaseScope===scope && state.leaseToken && state.leaseExpiresAt>Date.now()
      && state.queueWaitPhase==="after-send" && state.queueWaitReason==="conversation-view-not-current"
      && getConversationTailGap() && document.readyState==="complete" && navigator.onLine!==false
      && responseRetryIdle() && !normalizeText(getComposerText()) && !findConversationLimitNotice() && !findErrorRetryButton()
      && ![...document.querySelectorAll("[role='dialog'],[role='alertdialog'],[aria-modal='true']")].some(n=>isVisible(n)&&!isCqsUi(n)));
    if(!eligible() || submission.tailRecoveryReloadAt || record.probing || (record.probeAt && now-record.probeAt<60000)) return false;
    const api=window.__CQS_CONVERSATION_API__;
    if(typeof api?.readConversation!=="function" || typeof api?.activeMessages!=="function") return false;
    record.probeAt=now;record.probing=true;record.probeStatus="checking";
    try {
      const result=await api.readConversation();
      if(!eligible() || submission.tailRecoveryReloadAt || !result?.ok || result.conversationId!==scope.slice("conversation:".length)
        || !tailRecoveryTerminalProof(api.activeMessages(result.conversationData),submission,head.text)) {
        record.probeStatus="terminal-unverified";return false;
      }
      // Persist once per accepted attempt under the existing queue lease.
      // Never consume a repeat, send a prompt, or use the missing-response
      // resend budget. If the tail returns during persistence, do not reload.
      submission.tailRecoveryReloadAt=Date.now();
      if(!(await storageSet(state,scope))) {record.probeStatus="save-failed";return false;}
      if(!eligible()) {record.probeStatus="state-changed";return false;}
      record.probeStatus="reload";
      captureQueueDiagnostic("tail-reload","conversation-view-not-current","after-send");
      location.reload();
      return true;
    } catch (_) {record.probeStatus="probe-failed";return false;}
    finally {record.probing=false;}
  }

  function isConversationViewCurrent() {
    if(getConversationTailGap()) return false;
    const monitor = state.responseMonitor;
    if (!monitor.initialized || !monitor.lastUserKey) return true;
    const user = getLatestUserTurn();
    if (user && getTurnIdentity(user, "user") === monitor.lastUserKey) return true;
    // The user turn may be virtualized out while its already-observed response
    // remains mounted. Only that known assistant identity can complete the cycle.
    const assistant = getLatestAssistantTurn();
    return Boolean(monitor.lastAssistantKey
      && getTurnIdentity(assistant, "assistant") === monitor.lastAssistantKey);
  }

  function isTerminalWorkElement(element) {
    return Boolean(element.closest?.([
      "[data-status='completed']", "[data-status='complete']", "[data-status='done']",
      "[data-status='failed']", "[data-status='cancelled']", "[data-status='canceled']",
      "[data-state='completed']", "[data-state='complete']", "[data-state='done']",
    ].join(",")));
  }

  function isInActivityDetails(element, turn) {
    for (let node = element; node && node !== turn; node = node.parentElement) {
      if (node.previousElementSibling?.matches?.("[class~='group/activity-header']")) return true;
    }
    return false;
  }

  function getNativeStopButton() {
    const selectors = [
      "button[data-testid='stop-button']",
      "button[data-testid='composer-stop-button']",
      "button[data-testid*='stop-generating']",
      "button[aria-label='Stop']",
      "button[aria-label='Stop generating']",
      "button[aria-label*='Stop generating']",
      "button[aria-label*='Stop response']",
      "button[aria-label*='停止產生']",
      "button[aria-label*='停止生成']",
      "button[aria-label*='停止回覆']",
      "button[aria-label*='中止回覆']",
    ];

    const candidates = [];
    for (const selector of selectors) {
      try {
        candidates.push(...document.querySelectorAll(selector));
      } catch (_) {}
    }

    return [...new Set(candidates)]
      .filter((button) => {
        if (!isCurrentResponseElement(button) || isTerminalWorkElement(button) || button.dataset.cqsQueueButton === "1" || !isVisible(button) || button.disabled) return false;
        const testid = button?.dataset?.testid || "";
        const label = [
          button?.getAttribute?.("aria-label") || "",
          button?.getAttribute?.("title") || "",
          button?.textContent || "",
          testid,
        ].join(" ").toLowerCase();
        const explicitStop = /(stop-button|composer-stop-button|stop-generating)/i.test(testid);
        const looksStop = /(stop generating|stop response|停止產生|停止生成|停止回覆|中止回覆)/i.test(label);
        const looksVoiceOrAudio = /(voice|dictate|mic|microphone|audio|語音|麥克風|錄音|音訊)/i.test(label);
        // Plain Stop must belong to the current native composer, not a
        // sidebar, queue, audio or unrelated conversation control.
        const plainStop=button.getAttribute("aria-label")==="Stop";
        const editor=plainStop?getComposerInput():null;
        const form=editor?.closest?.("form[data-chatgpt-composer],form[data-thread-find-composer]");
        const trailing=plainStop?button.closest?.("[data-composer-trailing-controls]"):null;
        const scopedStop=Boolean(form && trailing && form.contains(button) && form.contains(trailing)
          && button.closest?.("form")===form && !isCqsUi(button));
        return explicitStop || ((looksStop || scopedStop) && !looksVoiceOrAudio);
      })
      .sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top)[0] || null;
  }

  function getStreamingIndicator() {
    const selectors = [
      "[data-message-author-role='assistant'][data-is-streaming='true']",
      "[data-testid^='conversation-turn-'] [data-is-streaming='true']",
      ".result-streaming",
      "[data-message-author-role='assistant'][aria-busy='true']",
    ];
    return [...document.querySelectorAll(selectors.join(","))]
      .find((element) => isCurrentResponseElement(element) && isVisible(element) && !isTerminalWorkElement(element)) || null;
  }

  function getLatestAssistantTurn() {
    const turns = getConversationTurns();
    const userIndex = turns.findLastIndex((turn) => turn.role === "user");
    const latest=turns.slice(userIndex + 1).filter(turn=>turn.role==="assistant").at(-1)?.node || null;
    // The newest mounted markdown may be a reasoning/activity fragment even
    // after the native final response has appeared. Prefer the visible final
    // in that same native turn; terminal state is still required below.
    const stateNode=latest?.closest?.("[data-talvt-turn-state]");
    if (stateNode) {
      const final=[...stateNode.querySelectorAll("[data-final-response][data-chatgpt-assistant-response]")]
        .filter(n=>isVisible(n) && !isCqsUi(n)).at(-1);
      if (final) return final;
    }
    return latest;
  }

  // In the virtualized transcript, require the current native turn's
  // explicit terminal state and final assistant response, not a Copy button.
  function getModernTurnEvidence(turn) {
    const stateNode = turn?.closest?.("[data-talvt-turn-state]");
    if (!stateNode) return null;
    const transcript = stateNode.closest("[data-rail-chat-transcript]");
    const mounted = transcript ? [...transcript.querySelectorAll("[data-talvt-turn-state]")].filter(n => isVisible(n) && !isCqsUi(n)) : [stateNode];
    const final = turn.closest("[data-final-response][data-chatgpt-assistant-response]");
    const latestFinal = [...stateNode.querySelectorAll("[data-final-response][data-chatgpt-assistant-response]")].filter(n => isVisible(n) && !isCqsUi(n)).at(-1);
    const current = Boolean(isVisible(stateNode) && !isCqsUi(stateNode) && mounted.at(-1) === stateNode);
    const complete = current && stateNode.getAttribute("data-talvt-turn-state") === "complete"
      && final && final === latestFinal && isVisible(final) && !isCqsUi(final)
      && !turn.closest("pre,code,[data-testid*='code-block']");
    return { current, complete: Boolean(complete), node: complete ? final : null };
  }

  function isWorkComposer(input) {
    return Boolean(input?.matches?.("[contenteditable='true'][data-composer-markdown]")
      && input.getAttribute("aria-label") === "Work with ChatGPT");
  }

  // Work can have a completed native task turn with an accepted user prompt
  // and no assistant Markdown body. Never apply this exception to Chat.
  function getWorkTurnEvidence(user, input) {
    if (!isWorkComposer(input) || !user?.hasAttribute?.("data-accepted-prompt-id")) return null;
    const turn = user.closest("[data-talvt-turn-state]");
    const transcript = turn?.closest("[data-rail-chat-transcript]");
    if (!turn || !transcript || !transcript.closest("[data-app-action-timeline-scroll]")) return null;
    const mounted = [...transcript.querySelectorAll("[data-talvt-turn-state]")].filter(n => isVisible(n) && !isCqsUi(n));
    if (mounted.at(-1) !== turn || !isVisible(user) || !isVisible(turn) || isCqsUi(user)) return null;
    const prompts = [...turn.querySelectorAll("[data-accepted-prompt-id]")].filter(n => isVisible(n) && !isCqsUi(n));
    if (prompts.at(-1) !== user || !user.closest("[data-turn-key]")) return null;
    const complete = turn.getAttribute("data-talvt-turn-state") === "complete";
    return {turn, user, transcript, complete};
  }

  function getWorkInteractionBlocker(evidence) {
    if (!evidence) return null;
    // Do not interact with approvals, consent or user-input requests. The
    // request-input activity root wraps the transcript even when idle, so
    // its mere existence is not evidence of a pending request.
    const root = evidence.transcript.closest("[data-request-input-activity-root]") || evidence.transcript;
    const explicit = "[aria-busy='true'],[data-response-starting]:not([data-response-starting='false']),[data-is-streaming='true'],[data-status='running'],[data-status='pending'],[data-state='loading'],[data-state='pending'],[role='progressbar']:not([aria-valuenow='100'])";
    const live = n => isVisible(n) && !isCqsUi(n) && !isTerminalWorkElement(n)
      && !n.closest("[data-markdown-text-style],pre,code,[data-accepted-prompt-id]")
      && (!n.closest("[data-talvt-turn-state]") || n.closest("[data-talvt-turn-state]") === evidence.turn);
    const active = [...root.querySelectorAll(explicit)].find(live);
    if (active) return active;
    const approval = /^(?:approve(?: once| always| request)?|allow(?: once| always| access)?|deny|reject|confirm(?: action| request)?|submit(?: answer| response)|answer questions?|continue with (?:this|the) action|grant access|accept changes)$/i;
    const controls = [...root.querySelectorAll("button,[role='button'],[role='dialog'],[role='alertdialog']"),...document.querySelectorAll("[role='dialog'],[role='alertdialog']")];
    return controls.find(n => live(n) && (n.matches("[role='dialog'],[role='alertdialog']")
      || approval.test(normalizeText(n.getAttribute("aria-label") || n.innerText || n.textContent || "")))) || null;
  }

  function getCurrentWorkCompletion() {
    if (getLatestConversationRole() !== "user" || !isConversationViewCurrent()) return null;
    const evidence = getWorkTurnEvidence(getLatestUserTurn(), getComposerInput());
    return evidence?.complete && !getWorkInteractionBlocker(evidence) ? evidence : null;
  }

  function getAssistantCompletionControl() {
    const turn = getLatestAssistantTurn();
    if (!isConversationViewCurrent()) return null;
    if (!turn) return getCurrentWorkCompletion()?.turn || null;
    const modern = getModernTurnEvidence(turn);
    if (modern) return modern.node;
    const selectors = [
      "button[data-testid='copy-turn-action-button']",
      "button[data-testid^='copy-turn-action-button']",
      "button[data-testid='copy-response-button']",
      "button[data-testid='good-response-turn-action-button']",
      "button[data-testid='bad-response-turn-action-button']",
      "button[aria-label*='Copy response']",
      "button[aria-label*='複製回覆']",
      "button[aria-label*='复制回复']",
    ];
    // New layouts may put response actions beside the inner data-turn element.
    // Expand only to its own response wrapper, never a container containing a user turn.
    const wrapper = turn.closest("[data-testid^='conversation-turn-'], article");
    const userSelector = "[data-turn='user'],[data-message-author-role='user'],[data-message-role='user'],[data-author-role='user'],[data-markdown-text-style='user-message']";
    const scope = wrapper && !wrapper.querySelector(userSelector) ? wrapper : turn;
    const segments = [...scope.querySelectorAll([
      "[data-message-author-role='assistant']", "[data-markdown-text-style='assistant-message']",
      "[data-message-role='assistant']", "[data-author-role='assistant']",
      "[class~='group/activity-header']", "[data-local-conversation-item-target-ids]",
    ].join(","))].filter((element) => isVisible(element) && !isCqsUi(element));
    const latestSegment = segments.at(-1) || turn;
    const eligible = (button) => isVisible(button) && !isCqsUi(button) && !isInActivityDetails(button, scope)
      && (latestSegment.contains(button) || Boolean(latestSegment.compareDocumentPosition(button) & 4));
    const known = [...scope.querySelectorAll(selectors.join(","))].find(eligible);
    if (known) return known;
    // The new UI uses "Copy" / "Copy message". A generic copy button alone
    // is not completion evidence: require a response action group with feedback.
    const feedback = "button[aria-label='Good response'],button[aria-label='Bad response'],button[aria-label='Thumbs up'],button[aria-label='Thumbs down']";
    return [...scope.querySelectorAll("button[aria-label='Copy'],button[aria-label='Copy message']")].find((button) => {
      if (!eligible(button) || button.closest("pre,code,[data-testid*='code-block']")) return false;
      for (let row = button.parentElement, depth = 0; row && row !== scope && depth < 4; row = row.parentElement, depth++) {
        if (!row.matches("[data-markdown-copy='exclude'],[role='group'],[data-message-actions]")) continue;
        if (row.querySelector(userSelector + ",pre,code")) continue;
        if ([...row.querySelectorAll(feedback)].some(eligible)) return true;
      }
      return false;
    }) || null;
  }

  function isHistoricalWorkElement(element) {
    const turn = getLatestAssistantTurn();
    if (!turn || !isInActivityDetails(element, turn)) return false;
    const completion = getAssistantCompletionControl();
    return Boolean(completion && !element.contains(completion)
      && (element.compareDocumentPosition(completion) & 4));
  }

  function isLikelyActiveWorkText(value) {
    const text = normalizeText(value);
    if (!text || text.length > 220) return false;
    const english = /(?:^|\b)(?:working|thinking|reasoning|searching|browsing|reading|writing|editing|creating|updating|applying|patching|saving|downloading|uploading|inspecting|analy[sz]ing|reviewing|checking|running|executing|compiling|building|testing|installing|fetching|generating|processing|calling|using|waiting)(?:\b|\.{2,}|…)/i;
    const chinese = /(?:正在(?:工作|思考|推理|搜尋|搜索|瀏覽|浏览|讀取|读取|撰寫|撰写|編輯|编辑|分析|檢查|检查|執行|执行|編譯|编译|建置|构建|測試|测试|安裝|安装|取得|获取|產生|生成|處理|处理|呼叫|调用|等待)|(?:工作|思考|推理|搜尋|搜索|瀏覽|浏览|讀取|读取|撰寫|撰写|編輯|编辑|分析|檢查|检查|執行|执行|編譯|编译|建置|构建|測試|测试|安裝|安装|產生|生成|處理|处理|等待)中)/;
    return english.test(text) || chinese.test(text);
  }

  function isLikelyFileWorkText(value) {
    const text = normalizeText(value);
    if (!text || text.length > 220) return false;
    const english = /(?:organis(?:e|ing)|organiz(?:e|ing)|processing|preparing|indexing|reading|analy[sz]ing|uploading|downloading|working\s+with)\s+(?:the\s+)?(?:file|files|document|documents|attachment|attachments)/i;
    const chinese = /(?:正在)?(?:整理|處理|处理|準備|准备|索引|讀取|读取|分析|上傳|上传|下載|下载)(?:檔案|档案|文件|附件)|(?:檔案|档案|文件|附件)(?:整理|處理|处理中|處理中|分析|讀取|读取|準備|准备)中/;
    return english.test(text) || chinese.test(text);
  }

  function getActiveWorkIndicator(retryingOwner=null) {
    const live = (element) => isCurrentResponseElement(element) && isVisible(element)
      && !isTerminalWorkElement(element) && !isHistoricalWorkElement(element)
      && !(retryingOwner && retryingOwner.contains(element) && element.matches("[data-response-starting]")
        && !element.matches("[aria-busy='true'],[data-is-streaming='true'],[data-state='loading'],[data-status='running'],[data-status='pending']"));
    // This boolean attribute is present on the live ChatGPT activity header even
    // when aria-live="off", CSS class names are hashed, and Send is already available.
    const starting = [...document.querySelectorAll("[data-response-starting]")]
      .find((element) => element.getAttribute("data-response-starting") !== "false" && live(element));
    if (starting) return starting;

    const turn = retryingOwner || getLatestAssistantTurn();
    const explicitSelectors = [
      "[aria-busy='true']", "[data-state='loading']", "[data-state='pending']",
      "[data-status='running']", "[data-status='pending']",
      "progress:not([value])", "[role='progressbar']:not([aria-valuenow='100'])",
      "button[aria-label*='Stop task']", "button[aria-label*='Stop tool']",
      "button[aria-label*='Cancel task']", "button[aria-label*='Cancel tool']",
      "button[aria-label*='停止工作']", "button[aria-label*='停止工具']",
      "button[aria-label*='取消工作']", "button[aria-label*='停止任务']", "button[aria-label*='取消任务']",
    ];
    if (turn) {
      const explicit = [turn, ...turn.querySelectorAll(explicitSelectors.join(","))]
        .find((element) => element.matches(explicitSelectors.join(",")) && live(element));
      if (explicit) return explicit;
    }

    const candidates = [...document.querySelectorAll([
      "[role='status']", "[aria-live='polite']", "[aria-live='assertive']",
      "[data-testid*='status']", "[data-testid*='thinking']", "[data-testid*='reasoning']",
      "[class*='shimmer']", "[class*='animate-']", "[class*='animate_']", "[class*='pulse']",
    ].join(","))];
    return candidates.find((element) => {
      if (!live(element)) return false;
      const text = element.innerText || element.textContent || element.getAttribute("aria-label") || "";
      if (!isLikelyActiveWorkText(text) && !isLikelyFileWorkText(text)) return false;
      const semantic = element.matches("[role='status'], [aria-live], [data-testid*='status']");
      const className = String(element.getAttribute("class") || "");
      let animated = /(?:shimmer|animate-|animate_|pulse)/i.test(className);
      try {
        const animation = window.getComputedStyle(element).animationName;
        animated = animated || Boolean(animation && animation !== "none");
      } catch (_) {}
      // An expanded reasoning/history panel is not an active operation.
      return semantic || animated;
    }) || null;
  }

  function getIdleVoiceButton() {
    const root = getComposerRoot() || document;
    return byBottomMostVisible([
      "button[data-composer-voice-start='true']",
      "button[data-dictation-button='idle']",
      "button[data-testid*='voice']",
      "button[data-testid*='speech']",
      "button[data-testid*='dictat']",
      "button[aria-label*='Voice']",
      "button[aria-label*='voice']",
      "button[aria-label*='Dictat']",
      "button[aria-label*='Microphone']",
      "button[aria-label*='語音']",
      "button[aria-label*='麥克風']",
      "button[aria-label*='錄音']",
      "button[aria-label*='音訊']",
    ], root);
  }

  function getDictationCommitButton() {
    const root = getComposerRoot() || document;
    return byBottomMostVisible([
      "button[aria-label='Submit dictation']",
      "button[aria-label*='Submit dictation']",
      "button[aria-label*='Finish dictation']",
      "button[aria-label*='Done dictation']",
      "button[aria-label*='Stop dictation']",
      "button[aria-label*='Stop recording']",
      "button[data-testid*='dictat'][aria-label*='Submit']",
      "button[data-testid*='dictat'][aria-label*='Finish']",
      "button[data-testid*='dictat'][aria-label*='Done']",
      "button[data-testid*='dictat'][aria-label*='Stop']",
      "button[aria-label*='提交聽寫']",
      "button[aria-label*='送出聽寫']",
      "button[aria-label*='完成聽寫']",
      "button[aria-label*='結束聽寫']",
      "button[aria-label*='停止聽寫']",
      "button[aria-label*='提交听写']",
      "button[aria-label*='发送听写']",
      "button[aria-label*='完成听写']",
      "button[aria-label*='结束听写']",
      "button[aria-label*='停止听写']",
    ], root);
  }

  function getActiveDictationControl() {
    const root = getComposerRoot() || document;
    return byBottomMostVisible([
      "button[aria-label='Submit dictation']",
      "button[aria-label*='Submit dictation']",
      "button[aria-label*='Cancel dictation']",
      "button[aria-label*='Stop dictation']",
      "button[aria-label*='Finish dictation']",
      "button[aria-label*='Done dictation']",
      "button[aria-label*='Stop recording']",
      "button[data-testid*='dictat'][aria-label*='Submit']",
      "button[data-testid*='dictat'][aria-label*='Cancel']",
      "button[data-testid*='dictat'][aria-label*='Stop']",
      "button[aria-label*='聽寫'][aria-label*='提交']",
      "button[aria-label*='聽寫'][aria-label*='取消']",
      "button[aria-label*='聽寫'][aria-label*='停止']",
      "button[aria-label*='聽寫'][aria-label*='完成']",
      "button[aria-label*='听写'][aria-label*='提交']",
      "button[aria-label*='听写'][aria-label*='取消']",
      "button[aria-label*='听写'][aria-label*='停止']",
      "button[aria-label*='听写'][aria-label*='完成']",
    ], root);
  }

  function getTranscriptionIndicator() {
    const root = getComposerRoot() || document;
    let candidates = [];
    try {
      candidates = [...root.querySelectorAll([
        "[role='status']",
        "[aria-live='polite']",
        "[aria-live='assertive']",
        "[data-testid*='transcrib']",
        "[data-state='transcribing']",
        "[data-status='transcribing']",
      ].join(","))];
    } catch (_) {}
    return candidates.find((node) => {
      if (!isVisible(node) || isCqsUi(node)) return false;
      const text = normalizeText([
        node.getAttribute?.("aria-label") || "",
        node.textContent || "",
      ].join(" "));
      return /(transcrib|dictation|正在轉錄|正在转录|轉錄中|转录中|處理聽寫|处理听写|語音轉文字|语音转文字)/i.test(text);
    }) || null;
  }

  async function finishDictationBeforeQueue(timeoutMs = 20000) {
    const active = getActiveDictationControl();
    if (!active) return { ok: true, active: false };

    if (state.dictationFinalizing) {
      return { ok: false, active: true, reason: "already-finalizing" };
    }

    const commit = getDictationCommitButton();
    if (!commit || isDisabled(commit)) {
      showToast(tr(
        "偵測到聽寫仍在進行，但找不到可安全完成聽寫的按鈕；請先手動結束聽寫再加入佇列。",
        "Dictation is still active, but a safe finish control could not be found. Finish dictation manually before adding to the queue.",
      ), { duration: 5200 });
      return { ok: false, active: true, reason: "no-commit-control" };
    }

    state.dictationFinalizing = true;
    const startedAt = Date.now();
    const beforeText = getComposerText();
    let lastText = beforeText;
    let lastTextChangeAt = startedAt;
    let changed = false;

    try {
      showToast(tr("正在結束聽寫並等待文字完成…", "Finishing dictation and waiting for the transcript…"), { duration: 2600 });
      commit.click();

      while (Date.now() - startedAt < timeoutMs) {
        const now = Date.now();
        const currentText = getComposerText();
        if (currentText !== lastText) {
          lastText = currentText;
          lastTextChangeAt = now;
          changed = true;
        }

        const dictationStillActive = Boolean(getActiveDictationControl());
        const transcribing = Boolean(getTranscriptionIndicator());
        const stableFor = now - lastTextChangeAt;
        const nonEmpty = Boolean(normalizeText(currentText));

        if (!dictationStillActive && !transcribing) {
          if (changed && nonEmpty && stableFor >= 650) {
            return { ok: true, active: true, transcriptChanged: true };
          }
          if (!changed && nonEmpty && now - startedAt >= 3500 && stableFor >= 1200) {
            return { ok: true, active: true, transcriptChanged: false };
          }
        }
        await wait(120);
      }

      showToast(tr(
        "聽寫文字尚未完成，這次沒有加入佇列。請等待文字出現後再按一次。",
        "The dictation transcript is not ready yet, so nothing was queued. Wait for the text to appear, then press the queue button again.",
      ), { duration: 6200 });
      return { ok: false, active: true, reason: "transcript-timeout" };
    } finally {
      state.dictationFinalizing = false;
    }
  }

  function hasBusyEvidence() {
    return Boolean(getNativeStopButton() || getStreamingIndicator() || getActiveWorkIndicator());
  }

  function hasStrongIdleComposerControl() {
    return Boolean(getSendButton(true) || getIdleVoiceButton());
  }

  function getComposerWaitReason() {
    const input = getComposerInput();
    if (!input || !isVisible(input) || input.disabled || input.readOnly
      || input.closest("[aria-disabled='true'], fieldset[disabled], [inert]")) return "composer-unavailable";
    if (getNativeStopButton()) return "native-stop-visible";
    if (getStreamingIndicator()) return "streaming";
    if (getActiveWorkIndicator()) return "active-work";
    const modern = getModernTurnEvidence(getLatestAssistantTurn());
    if (modern && !modern.complete) return "completion-control-missing";
    const work = getWorkTurnEvidence(getLatestUserTurn(), input);
    if (work && getWorkInteractionBlocker(work)) return "work-input-or-activity";
    if (work && !work.complete) return "work-turn-incomplete";
    if (getActiveDictationControl() || getTranscriptionIndicator()) return "dictation-active";
    if (!hasStrongIdleComposerControl()) return "idle-control-missing";
    return "";
  }

  function isComposerReadyForQueue() {
    return !getComposerWaitReason();
  }

  function getLatestConversationRole() {
    return getConversationTurns().at(-1)?.role || "";
  }

  function getConversationCounts() {
    const turns = getConversationTurns();
    return {
      user: turns.filter((turn) => turn.role === "user").length,
      assistant: turns.filter((turn) => turn.role === "assistant").length,
    };
  }

  function normalizeText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function getLastAssistantText(max = 220) {
    const turn = getLatestAssistantTurn();
    const clean = normalizeText(turn?.innerText || turn?.textContent || "");
    return clean.length > max ? clean.slice(0, max) + "…" : clean;
  }

  function getLastAssistantSignature() {
    const turn = getLatestAssistantTurn();
    if (!turn) {
      const work = getCurrentWorkCompletion();
      return work ? "work-complete:" + getTurnIdentity(work.user, "user") : "";
    }
    return getTurnIdentity(turn, "assistant") + ":" + contentFingerprint(turn.innerText || turn.textContent || "");
  }

  function isPageForeground() {
    return document.visibilityState === "visible" && document.hasFocus();
  }

  async function ensureAudioContext() {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) return null;
    try {
      state.audioContext ||= new AudioContextCtor();
      if (state.audioContext.state === "suspended") await state.audioContext.resume();
      return state.audioContext;
    } catch (_) {
      return null;
    }
  }

  async function playCompletionChime() {
    const context = await ensureAudioContext();
    if (!context) return false;
    try {
      const now = context.currentTime;
      const master = context.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(0.085, now + 0.015);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 0.68);
      master.connect(context.destination);

      for (const [frequency, offset, duration] of [[659.25, 0, 0.30], [880, 0.18, 0.42]]) {
        const oscillator = context.createOscillator();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, now + offset);
        oscillator.connect(master);
        oscillator.start(now + offset);
        oscillator.stop(now + offset + duration);
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function prepareCompletionAudio() {
    if (!state.notificationSettings.enabled || !state.notificationSettings.sound) return;
    ensureAudioContext();
  }

  async function notifyResponseCompleted() {
    const now = Date.now();
    const completionKey = `${location.pathname}|${getLastAssistantSignature() || getConversationCounts().assistant}`;
    if (completionKey === state.lastCompletionNoticeKey && now - state.lastCompletionNoticeAt < 15000) return;
    state.lastCompletionNoticeKey = completionKey;
    state.lastCompletionNoticeAt = now;

    const settings = state.notificationSettings;
    if (!settings.enabled) return;
    if (settings.onlyWhenHidden && isPageForeground()) return;

    if (settings.sound) playCompletionChime();

    if (settings.desktop) {
      const conversationTitle = normalizeText(document.title).replace(/\s*[-–—|]\s*ChatGPT\s*$/i, "");
      const preview = getLastAssistantText(220);
      sendExtensionMessage({
        type: "CQS_RESPONSE_COMPLETE",
        title: conversationTitle && !/^chatgpt$/i.test(conversationTitle)
          ? tr("ChatGPT 回覆完成｜{title}", "ChatGPT response complete | {title}", { title: conversationTitle.slice(0, 48) })
          : tr("ChatGPT 回覆完成", "ChatGPT response complete"),
        message: preview || tr("ChatGPT 已完成這次回覆。", "ChatGPT has finished this response."),
      });
    }
  }

  function resetResponseMonitor({ keepBusy = false, preserveCycle = false } = {}) {
    const monitor = state.responseMonitor;
    const previous = { ...monitor };
    const turns = getConversationTurns();
    const user = turns.filter((turn) => turn.role === "user").at(-1)?.node || null;
    const preserve = preserveCycle && Boolean(previous.cycleStartedAt);
    const now = Date.now();
    monitor.initialized = true;
    monitor.path = location.pathname;
    monitor.lastUserKey = getTurnIdentity(user, "user") || (preserve ? previous.lastUserKey : "");
    monitor.lastUserTurnOrder = getTurnOrder(user) ?? (preserve ? previous.lastUserTurnOrder : null);
    monitor.seenUserKeys = preserve ? previous.seenUserKeys : new Set();
    monitor.seenUserTurnOrders = preserve ? previous.seenUserTurnOrders : new Set();
    for (const turn of turns.filter((entry) => entry.role === "user")) {
      monitor.seenUserKeys.add(getTurnIdentity(turn.node, "user"));
      const order = getTurnOrder(turn.node);
      if (order !== null) monitor.seenUserTurnOrders.add(order);
    }
    monitor.lastUserCount = turns.filter((turn) => turn.role === "user").length;
    monitor.lastAssistantCount = turns.filter((turn) => turn.role === "assistant").length;
    monitor.lastAssistantKey = getTurnIdentity(getLatestAssistantTurn(), "assistant") || (preserve ? previous.lastAssistantKey : "");
    monitor.lastAssistantSignature = getLastAssistantSignature();
    const busyNow = Boolean(keepBusy && hasBusyEvidence());
    const awaitingCompletion = Boolean(user && !getAssistantCompletionControl());
    monitor.active = busyNow || awaitingCompletion || (preserve && previous.active);
    monitor.pendingUser = awaitingCompletion || (preserve && previous.pendingUser);
    monitor.pendingUserAt = monitor.pendingUser ? (preserve && previous.pendingUserAt || now) : 0;
    monitor.activitySeen = busyNow || (preserve && previous.activitySeen);
    monitor.assistantSeen = Boolean(monitor.active && getLatestAssistantTurn());
    monitor.stableIdleTicks = 0;
    monitor.cycleStartedAt = preserve ? previous.cycleStartedAt : monitor.active ? now : 0;
    monitor.lastAssistantChangeAt = preserve ? previous.lastAssistantChangeAt : monitor.active ? now : 0;
    monitor.lastCompletedAt = preserve ? previous.lastCompletedAt : 0;
  }

  function responseMonitorTick() {
    // Never overwrite the known active user/assistant identity with older
    // mounted history while the native transcript advertises newer turns.
    if(getConversationTailGap()) return;
    const monitor = state.responseMonitor;
    if (!monitor.initialized || monitor.path !== location.pathname) {
      const previousConversationId = getConversationId(monitor.path);
      const nextConversationId = getConversationId(location.pathname);
      const draftRouteBecameConversation = !previousConversationId && Boolean(nextConversationId);
      resetResponseMonitor({ keepBusy: true, preserveCycle: draftRouteBecameConversation && Boolean(monitor.cycleStartedAt) });
      return;
    }

    const turns = getConversationTurns();
    const user = turns.filter((turn) => turn.role === "user").at(-1)?.node || null;
    const userKey = getTurnIdentity(user, "user");
    const userOrder = getTurnOrder(user);
    const counts = getConversationCounts();
    const now = Date.now();
    const olderTurn = userOrder !== null && monitor.lastUserTurnOrder !== null && userOrder < monitor.lastUserTurnOrder;
    // Editing an earlier prompt replaces a known turn with a new identity. An
    // unseen older ordinal alone can instead be history mounted by scrolling.
    const replacedEarlierTurn = olderTurn && monitor.seenUserTurnOrders.has(userOrder);
    const newUser = Boolean(userKey && userKey !== monitor.lastUserKey
      && (!olderTurn || replacedEarlierTurn) && !monitor.seenUserKeys.has(userKey));
    for (const turn of turns.filter((entry) => entry.role === "user")) {
      monitor.seenUserKeys.add(getTurnIdentity(turn.node, "user"));
      const order = getTurnOrder(turn.node);
      if (order !== null) monitor.seenUserTurnOrders.add(order);
    }

    if (newUser) {
      monitor.lastUserKey = userKey;
      monitor.lastUserTurnOrder = userOrder;
      monitor.active = true;
      monitor.pendingUser = true;
      monitor.pendingUserAt = now;
      monitor.activitySeen = false;
      monitor.assistantSeen = false;
      monitor.stableIdleTicks = 0;
      monitor.cycleStartedAt = now;
      monitor.lastAssistantChangeAt = 0;
      monitor.lastAssistantKey = "";
      monitor.lastAssistantSignature = "";
      monitor.lastCompletedAt = 0;
    }

    // A virtualized history view can temporarily show only older messages.
    // Keep the known current cycle rather than treating scrollback as a new send.
    if (!isConversationViewCurrent()) return;

    const signature = getLastAssistantSignature();
    // A native max-context error is terminal, not a slow assistant reply.
    // Do not announce successful completion or clear a queued receipt.
    const lengthNotice=(monitor.active||monitor.pendingUser)?findConversationLimitNotice():null;
    if(lengthNotice && !rolloverSourceBusy(lengthNotice)) {
      monitor.active=false;monitor.pendingUser=false;monitor.pendingUserAt=0;
      monitor.activitySeen=false;monitor.stableIdleTicks=0;
      monitor.lastUserCount=counts.user;monitor.lastAssistantCount=counts.assistant;
      monitor.lastAssistantSignature=signature;
      return;
    }
    const assistantKey = getTurnIdentity(getLatestAssistantTurn(), "assistant");
    if (assistantKey) monitor.lastAssistantKey = assistantKey;
    const assistantChanged = Boolean(signature && signature !== monitor.lastAssistantSignature);
    const busy = hasBusyEvidence();
    if (busy) {
      if (!monitor.active) {
        monitor.active = true;
        monitor.pendingUser = true;
        monitor.pendingUserAt = now;
        monitor.cycleStartedAt = now;
        monitor.lastCompletedAt = 0;
        monitor.assistantSeen = false;
      }
      monitor.activitySeen = true;
      monitor.stableIdleTicks = 0;
    }
    if (assistantChanged && (monitor.active || monitor.pendingUser)) {
      monitor.active = true;
      monitor.assistantSeen = true;
      monitor.lastAssistantChangeAt = now;
      monitor.stableIdleTicks = 0;
    }

    const completionControl = getAssistantCompletionControl();
    if (monitor.active && signature && completionControl) monitor.assistantSeen = true;
    if (monitor.active && !busy) {
      if (monitor.assistantSeen && completionControl && isComposerReadyForQueue()) {
        monitor.stableIdleTicks += 1;
        if (monitor.stableIdleTicks >= 3) {
          monitor.active = false;
          monitor.pendingUser = false;
          monitor.pendingUserAt = 0;
          monitor.activitySeen = false;
          monitor.stableIdleTicks = 0;
          monitor.lastCompletedAt = now;
          notifyResponseCompleted();
        }
      } else {
        monitor.stableIdleTicks = 0;
      }
    }
    monitor.lastUserCount = counts.user;
    monitor.lastAssistantCount = counts.assistant;
    monitor.lastAssistantSignature = signature;
  }

  const ERROR_RETRY_LABEL = /^(?:retry(?: response| generation)?|try again|retry generating|重試|重新嘗試|再試一次|再试一次|重试|重新尝试|thử lại)$/i;
  const ERROR_TEXT = /something went wrong|an error occurred|error (?:generating|in message stream)|network (?:error|connection|problem)|connection (?:lost|interrupted|failed)|failed to (?:fetch|generate|load|connect)|unable to (?:generate|load|connect)|response (?:was )?interrupted|stream (?:error|interrupted)|出了點問題|出了点问题|發生錯誤|发生错误|出現錯誤|出现错误|網路錯誤|网络错误|無法產生|无法生成|生成.{0,6}(?:失敗|失败)|lỗi mạng|mất kết nối/i;
  const NATIVE_RETRY_ID = /^(?:retry-button|retry-response-button|retry-generation-button|retry-error-button|error-retry-button|retry-turn-action-button)$/i;
  const AUTO_RETRY_MIN_GAP_MS = 4000;
  const AUTO_RETRY_MAX_PER_TURN = 5;
  const autoRetry = {lastAt:0,turnKey:"",count:0,observedKey:"",observedAt:0,exhausted:false};

  function retryButtonLabel(button) {
    return [button.getAttribute("aria-label"),button.getAttribute("title"),button.innerText,button.textContent]
      .some(value=>ERROR_RETRY_LABEL.test(normalizeText(value)));
  }

  // error_stream.json: the native error alert is outside the state node,
  // but inside the current virtualized turn. The Retry button is text-only.
  function findNativeStreamRetry(user,userKey) {
    const wrapper=user?.closest?.("[data-virtualized-turn]");
    const modern=user?.closest?.("[data-talvt-turn-state]");
    if(!wrapper || !modern || !wrapper.contains(modern) || !isVisible(wrapper) || isCqsUi(wrapper)) return null;
    const transcript=wrapper.closest("[data-rail-chat-transcript],[data-chatgpt-conversation-selection-target][data-thread-find-target]");
    if(!transcript || [...transcript.querySelectorAll("[data-virtualized-turn]")].filter(n=>isVisible(n)&&!isCqsUi(n)).at(-1)!==wrapper) return null;
    const assistant=getLatestAssistantTurn();
    if(assistant && assistant.closest("[data-virtualized-turn]")!==wrapper) return null;
    const excluded="form,[role='menu'],[role='dialog'],[role='alertdialog'],nav,pre,code,[data-testid*='code-block'],[data-accepted-prompt-id],[data-markdown-text-style],.markdown,[data-dil-response],[data-final-response]";
    const matches=[];
    for(const alert of wrapper.querySelectorAll("aside[role='alert']")) {
      if(!isVisible(alert)||isCqsUi(alert)||alert.closest(excluded)||alert.closest("[data-virtualized-turn]")!==wrapper) continue;
      const label=normalizeText(alert.innerText||alert.textContent||"");
      if(label.length>600 || !/\berror in message stream\b/i.test(label)) continue;
      for(const button of alert.querySelectorAll("button,[role='button']")) {
        if(!isVisible(button)||isCqsUi(button)||button.disabled||button.isConnected===false
          || button.getAttribute("aria-disabled")==="true" || button.closest(excluded)
          || button.closest("aside[role='alert']")!==alert || !retryButtonLabel(button)) continue;
        matches.push({button,owner:modern,userKey,modern,errorNode:alert,streamAlert:true});
      }
    }
    return matches.length===1?matches[0]:null;
  }

  // Native turn ownership is essential: an old error or a Retry button in
  // rendered prose, a dialog, a tool approval, or another chat must not click.
  function findErrorRetryEvidence() {
    const user=getLatestUserTurn();
    if (!user || !isConversationViewCurrent()) return null;
    const userKey=getTurnIdentity(user,"user");
    if (!userKey) return null;
    const stream=findNativeStreamRetry(user,userKey);
    if(stream) return stream;
    const modern=user.closest("[data-talvt-turn-state]");
    const transcript=modern?.closest("[data-rail-chat-transcript]");
    if (modern && (!transcript || [...transcript.querySelectorAll("[data-talvt-turn-state]")].filter(n=>isVisible(n)&&!isCqsUi(n)).at(-1)!==modern)) return null;
    const assistant=getLatestAssistantTurn();
    const legacy=assistant?.closest("[data-testid^='conversation-turn-'],article,[data-turn='assistant']") || assistant;
    const owner=modern || legacy;
    if (!owner || !isVisible(owner) || isCqsUi(owner)) return null;
    for (const button of [...owner.querySelectorAll("button,[role='button']")].reverse()) {
      if (isCqsUi(button) || !isVisible(button) || button.disabled || button.isConnected===false || button.getAttribute("aria-disabled")==="true") continue;
      if (button.closest("form,[role='menu'],[role='dialog'],[role='alertdialog'],nav,aside,pre,code,[data-testid*='code-block'],[data-accepted-prompt-id],[data-markdown-text-style],.markdown,[data-dil-response]")) continue;
      if (modern && button.closest("[data-talvt-turn-state]")!==modern) continue;
      if (!modern && !isCurrentResponseElement(button)) continue;
      const nativeId=NATIVE_RETRY_ID.test(button.getAttribute("data-testid")||"");
      if (!nativeId && !retryButtonLabel(button)) continue;
      // Require an actual local error, or an explicit native retry test ID
      // on a failed/incomplete native turn. Never use the entire answer text.
      let errorNode=null;
      for (let node=button.parentElement,depth=0;node && node!==owner && depth<5;node=node.parentElement,depth++) {
        if (node.querySelector("[data-accepted-prompt-id],[data-final-response],pre,code,[data-markdown-text-style]")) break;
        const text=normalizeText(node.innerText||node.textContent||"");
        if (text.length<=600 && ERROR_TEXT.test(text)) {errorNode=node;break;}
        if (node.matches("[data-status='failed'],[data-state='error'],[data-status='error']")) {errorNode=node;break;}
      }
      const failed=modern && /^(?:failed|error|interrupted)$/.test(modern.getAttribute("data-talvt-turn-state")||"");
      if (!errorNode && !(nativeId && failed)) continue;
      return {button,owner,userKey,modern,errorNode,
        streamAlert:Boolean(errorNode && /\berror in message stream\b/i.test(normalizeText(errorNode.innerText||errorNode.textContent||"")))};
    }
    return null;
  }

  function findErrorRetryButton() {return findErrorRetryEvidence()?.button || null;}

  function nativeRetryOwnsQueue(evidence) {
    if (!state.initialized || !state.running || state.abort || state.userStopped || state.pausedReason || state.storageFault || state.scopeSwitching || state.rolloverId || state.rolloverRecovering || state.leaseInterrupted) return false;
    if (!state.activeRunScope || state.scopeKey!==state.activeRunScope || state.activeRunScope!==getScopeKeyForLocation()
      || state.leaseScope!==state.activeRunScope || !state.leaseToken || state.leaseExpiresAt<=Date.now()) return false;
    const head=state.queue[0];
    if (head?.status!=="awaiting-response" || !head.submission || normalizeText(getComposerText())) return false;
    if (head.submission.acceptedUserKey) return evidence.userKey===head.submission.acceptedUserKey;
    // Older receipts may not have acceptedUserKey. Match the submitted text
    // and a new strong native user identity rather than a virtualized count.
    return acceptedSubmissionKey(head)===evidence.userKey;
  }

  function nativeRetryHardBlocked(evidence) {
    if (getNativeStopButton() || getStreamingIndicator() || getActiveDictationControl() || getTranscriptionIndicator()) return true;
    if (isWorkComposer(getComposerInput())) return true;
    // Only a response-starting marker in the same failed turn may be stale.
    // Any other live work remains a blocker, including a concurrent tool.
    return Boolean(getActiveWorkIndicator(evidence.owner));
  }

  function autoRetryOnError() {
    if (state.autoRetryDisabled || timeoutRolloverReceipt(state,state.scopeKey,location.pathname) || findConversationLimitNotice()) return false;
    const evidence=findErrorRetryEvidence();
    if (!evidence || evidence.streamAlert || !nativeRetryOwnsQueue(evidence) || nativeRetryHardBlocked(evidence)) {
      autoRetry.observedKey="";autoRetry.observedAt=0;
      return false;
    }
    const now=Date.now(),key=state.scopeKey+":"+evidence.userKey;
    if (autoRetry.turnKey!==key) {autoRetry.turnKey=key;autoRetry.count=0;autoRetry.exhausted=false;}
    if (autoRetry.observedKey!==key) {autoRetry.observedKey=key;autoRetry.observedAt=now;return false;}
    // Require the error to remain present and idle over multiple polls.
    if (now-autoRetry.observedAt<2500 || now-autoRetry.lastAt<Math.min(60000,AUTO_RETRY_MIN_GAP_MS*2**Math.max(0,autoRetry.count-1))) return false;
    if (autoRetry.count>=AUTO_RETRY_MAX_PER_TURN) {
      if (!autoRetry.exhausted) {
        autoRetry.exhausted=true;
        captureQueueDiagnostic("native-retry-exhausted","native-retry-exhausted","after-send");
        showToast("ChatGPT Retry limit reached. Queue preserved; retry the response manually.",{duration:7200});
      }
      return false;
    }
    const current=findErrorRetryEvidence();
    if (!current || current.button!==evidence.button || current.userKey!==evidence.userKey || !nativeRetryOwnsQueue(current) || nativeRetryHardBlocked(current)) return false;
    autoRetry.count++;
    autoRetry.lastAt=now;
    autoRetry.observedKey="";autoRetry.observedAt=0;
    current.button.click();
    captureQueueDiagnostic("native-retry-click","native-retry-click","after-send");
    showToast(tr("偵測到 ChatGPT 錯誤，已自動按下重試（{n}/{max}）","ChatGPT response error: Retry clicked ({n}/{max}). Queue preserved.",{n:autoRetry.count,max:AUTO_RETRY_MAX_PER_TURN}),{duration:2600});
    return true;
  }

  function getComposerContainer(input) {
    return input?.closest("[data-composer-surface-variant]") || input?.closest("form")
      || input?.closest("fieldset") || null;
  }

  function getComposerRoot() {
    const input = getComposerInput();
    const container = getComposerContainer(input);
    if (container) return container;
    const send = getSendButton(false);
    return send?.closest("form") || input?.closest("[data-testid]") || send?.parentElement || null;
  }

  // User preference: use the native High reasoning effort, not a DOM
  // attribute rewrite or an internal API. Never select a different model.
  const REASONING_PICKER="[data-composer-model-picker] button[data-composer-navigation-target='reasoning'][data-selected-reasoning-effort]";
  const reasoningPreference={seen:false,pending:null,lastIdleAttempt:0,stage:"idle",lastFailure:null,sliderActions:[]};
  function getReasoningPicker() {
    const input=getComposerInput(),root=getComposerRoot();
    const form=input?.closest("form");
    const candidates=[...new Set([...(root?.querySelectorAll(REASONING_PICKER)||[]),...(form?.querySelectorAll(REASONING_PICKER)||[])])]
      .filter(n=>isVisible(n)&&!isCqsUi(n)&&n.isConnected!==false);
    if (candidates.length!==1) return null;
    reasoningPreference.seen=true;
    return candidates[0];
  }
  function reasoningEffortStatus() {
    const picker=getReasoningPicker();
    if (picker) return picker.getAttribute("data-selected-reasoning-effort")==="high"?"high":"not-high";
    // Do not break legacy layouts or Work mode with no reasoning control.
    // After observing the native picker, a transient missing control in Chat
    // is not positive evidence of High.
    return reasoningPreference.seen && !isWorkComposer(getComposerInput())?"unavailable":"unsupported";
  }
  function currentModelAllowed(value=state) {
    return value.useCurrentModel===true && value.running===true && !value.scheduledSendActive
      && Boolean(value.scopeKey) && value.activeRunScope===value.scopeKey
      && value.scopeKey===getScopeKeyForLocation();
  }
  function currentModelReady() {
    const picker=getReasoningPicker();
    return Boolean(picker && !isDisabled(picker) && picker.getAttribute("aria-expanded")!=="true"
      && normalizeText(picker.getAttribute("data-selected-reasoning-effort")));
  }
  function reasoningReady() {
    if(currentModelAllowed()) return currentModelReady();
    const effort=reasoningEffortStatus();
    return effort==="unsupported" || (effort==="high" && reasoningMenuClosed());
  }
  const REASONING_POPUPS="[role='menu'],[role='listbox'],[data-radix-popper-content-wrapper] > [data-state='open']";
  function visibleReasoningMenus() {
    return [...document.querySelectorAll(REASONING_POPUPS)].filter(n=>isVisible(n)&&!isCqsUi(n)
      && !n.closest?.("[data-rail-chat-transcript],[data-dil-response],[data-markdown-text-style]"));
  }
  function ownedReasoningMenu(picker,before) {
    if (!picker || picker.getAttribute("aria-expanded")!=="true") return null;
    const menus=visibleReasoningMenus().filter(n=>!before.includes(n));
    const controls=picker.getAttribute("aria-controls"),id=picker.id;
    const linked=menus.filter(n=>(controls&&n.id===controls)||(id&&String(n.getAttribute("aria-labelledby")||"").split(/\s+/).includes(id)));
    if (linked.length===1) return linked[0];
    if (linked.length>1) return null;
    const explicit=controls&&document.getElementById?.(controls);
    if (explicit && !before.includes(explicit) && isVisible(explicit) && !isCqsUi(explicit)
      && !explicit.closest("[data-rail-chat-transcript],[data-dil-response],[data-markdown-text-style]")
      && explicit!==picker && !explicit.contains(picker)) return explicit;
    // Some Radix popovers expose both an outer wrapper and a menu.
    const outer=menus.filter(n=>!menus.some(other=>other!==n&&other.contains?.(n)));
    return outer.length===1?outer[0]:null;
  }
  function reasoningMenuClosed() {
    return !visibleReasoningMenus().length && getReasoningPicker()?.getAttribute("aria-expanded")!=="true"
      && !document.querySelector("[role='dialog'][aria-modal='true'],[role='alertdialog']");
  }

  // Pre-existing popups must be explicitly linked to the current composer
  // picker. Do not dismiss an unrelated menu merely because it is visible.
  function linkedReasoningMenu(picker,before=[]) {
    if(!picker || picker.getAttribute("aria-expanded")!=="true") return null;
    const controls=picker.getAttribute("aria-controls"),id=picker.id;
    const linked=visibleReasoningMenus().filter(n=>!before.includes(n)
      && ((controls&&n.id===controls)||(id&&String(n.getAttribute("aria-labelledby")||"").split(/\s+/).includes(id))));
    return linked.length===1?linked[0]:null;
  }

  function reasoningOperationGuard() {
    const scope=getScopeKeyForLocation(),path=location.pathname;
    const userKey=getTurnIdentity(getLatestUserTurn(),"user"),draft=normalizeText(getComposerText());
    return ()=>!state.abort&&!state.storageFault&&!state.scopeSwitching
      && scope===getScopeKeyForLocation()&&path===location.pathname
      && userKey===getTurnIdentity(getLatestUserTurn(),"user")&&draft===normalizeText(getComposerText())
      && !getNativeStopButton()&&!getStreamingIndicator()&&!getActiveWorkIndicator()
      && !getActiveDictationControl()&&!getTranscriptionIndicator()&&!findConversationLimitNotice();
  }

  // Escape alone is not reliable for a Radix slider with focus on a nested
  // row. Close via native events, wait for real dismissal after each step,
  // and never toggle the trigger again after it has closed.
  async function closeReasoningMenu(valid,before=[],openedPicker=null) {
    const dialog=()=>document.querySelector("[role='dialog'][aria-modal='true'],[role='alertdialog']");
    const live=()=>{
      if(!valid() || dialog()) return null;
      const picker=getReasoningPicker();
      const menu=linkedReasoningMenu(picker,before) || (picker && picker===openedPicker?ownedReasoningMenu(picker,before):null);
      return menu && !isDisabled(picker)?{picker,menu}:null;
    };
    const settled=async()=>{
      let ticks=0;
      for(let i=0;i<8;i++){
        if(!valid()||dialog()) return false;
        if(reasoningMenuClosed()) {if(++ticks>=2) return true;} else ticks=0;
        await wait(100);
      }
      return false;
    };
    if(await settled()) return true;
    const actions=[
      ({menu})=>{
        const active=document.activeElement;
        const target=active&&menu.contains?.(active)?active:menu;
        target.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",code:"Escape",bubbles:true,cancelable:true,composed:true}));
      },
      ({picker})=>picker.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,cancelable:true,composed:true,button:0,buttons:1,pointerId:1,pointerType:"mouse",isPrimary:true})),
      ({picker})=>picker.click(),
      ({menu})=>{
        const input=getComposerInput();
        if(!input||!isVisible(input)||menu.contains?.(input)||input.isConnected===false) return;
        const opts={bubbles:true,cancelable:true,composed:true,button:0,pointerId:1,pointerType:"mouse",isPrimary:true};
        input.dispatchEvent?.(new PointerEvent("pointerdown",{...opts,buttons:1}));
        if(input.isConnected!==false) input.dispatchEvent?.(new PointerEvent("pointerup",{...opts,buttons:0}));
      }
    ];
    for(const action of actions) {
      if(!valid()||dialog()) return false;
      if(reasoningMenuClosed()) return settled();
      const owned=live();
      if(!owned) return false;
      action(owned);
      if(await settled()) return true;
    }
    return false;
  }

  const EFFORT_ROW="[role='menuitemradio'],[role='menuitem'],[role='option'],[role='radio'],button,[role='button'],[data-reasoning-effort],[tabindex]";
  function effortOptionEnabled(node,menu) {
    if (!node||!isVisible(node)||isCqsUi(node)||node.isConnected===false) return false;
    for (let n=node;n&&n!==menu;n=n.parentElement) {
      if (isDisabled(n)||n.getAttribute("data-disabled")!==null||n.getAttribute("aria-disabled")==="true"||n.getAttribute("aria-hidden")==="true"||n.getAttribute("inert")!==null) return false;
    }
    return true;
  }
  const HIGH_EFFORT_LABEL=/^(?:high(?: (?:reasoning |thinking )?effort| thinking| reasoning)?|(?:think|thinking|reasoning)\s*\(high\))$/i;
  function exactHighLabel(node) {
    const value=node.getAttribute("data-reasoning-effort");
    if (value!==null) return value==="high";
    const label=normalizeText(node.getAttribute("aria-label"));
    if (HIGH_EFFORT_LABEL.test(label)) return true;
    if (/^(?:extra[ -]high|medium|low|instant)\b/i.test(label)) return false;
    const line=String(node.innerText||"").split(/\r?\n/).map(normalizeText).find(Boolean);
    return HIGH_EFFORT_LABEL.test(line||"")||HIGH_EFFORT_LABEL.test(normalizeText(node.textContent));
  }
  // newui.json: radio rows in a model list, not a dedicated effort menu.
  // Never infer High from the row's position or selected status.
  function activeModelPickerLists(menu) {
    return [...(menu?.querySelectorAll?.("[data-model-picker-list='true']")||[])]
      .filter(n=>n.matches?.("[data-model-picker-list='true']") && effortOptionEnabled(n,menu));
  }
  function findModelListHigh(menu,lists) {
    if(lists.length!==1) return null;
    const rows=[...lists[0].querySelectorAll("[role='menuitemradio']")]
      .filter(n=>effortOptionEnabled(n,menu)&&exactHighLabel(n));
    return rows.length===1?rows[0]:null;
  }
  // Some fresh chats open the model-selection subview instead of the
  // effort panel. Only reselect the already selected native model, never
  // guess a different model or treat a model row as High.
  function selectedReasoningModelRow(menu) {
    const lists=activeModelPickerLists(menu);
    if(lists.length!==1) return null;
    const rows=[...lists[0].querySelectorAll("[role='menuitemradio'][data-model-selected='true'][aria-checked='true']")]
      .filter(n=>effortOptionEnabled(n,menu));
    return rows.length===1?rows[0]:null;
  }
  function findHighReasoningOption(menu) {
    if (!menu) return null;
    const modelLists=activeModelPickerLists(menu);
    if(modelLists.length) return findModelListHigh(menu,modelLists);
    const matches=[...menu.querySelectorAll(EFFORT_ROW)].filter(n=>effortOptionEnabled(n,menu)&&exactHighLabel(n));
    const choices=matches.filter(n=>!matches.some(other=>other!==n&&n.contains?.(other)));
    if (choices.length===1) {
      // Prefer the actual nested label: pointer/click bubbles to the native
      // row, even when its handler is delegated to the containing span.
      const labels=[...choices[0].querySelectorAll("span")].filter(n=>n.childElementCount===0&&exactHighLabel(n)&&effortOptionEnabled(n,menu));
      return labels.length===1?labels[0]:choices[0];
    }
    if (choices.length>1) return null;
    // New ChatGPT UI may render plain nested spans without menuitem roles.
    // Search only inside the newly opened reasoning popup, never the page
    // or the closed trigger itself. Require a single exact High leaf.
    const labels=[...menu.querySelectorAll("span")].filter(n=>{
      if (n.childElementCount!==0||!/^high$/i.test(normalizeText(n.textContent))||!effortOptionEnabled(n,menu)) return false;
      const row=n.closest(EFFORT_ROW);
      if (row && row!==menu && menu.contains(row)) {
        const explicit=row.getAttribute("data-reasoning-effort");
        const label=normalizeText(row.getAttribute("aria-label"));
        const text=normalizeText(row.textContent);
        if ((explicit!==null&&explicit!=="high")||/^(?:extra[ -]high|medium|low|instant)\b/i.test(label)||/^extra[ -]high\b/i.test(text)) return false;
      }
      // Reject split labels such as <span>Extra</span><span>High</span>.
      for (let p=n.parentElement;p&&p!==menu;p=p.parentElement) {
        if (/^extra[ -]?high$/i.test(normalizeText(p.textContent))) return false;
        if (p===row) break;
      }
      return true;
    });
    return labels.length===1?labels[0]:null;
  }
  function activateHighLabel(node) {
    // Native events must bubble from the span, not from the entire popup.
    // Dispatch pointer events for pointer-driven menus; click only if the
    // target still exists (pointerup may already select and close the menu).
    const opts={bubbles:true,cancelable:true,button:0,pointerId:1,pointerType:"mouse",isPrimary:true};
    node.dispatchEvent?.(new PointerEvent("pointerdown",{...opts,buttons:1}));
    if (node.isConnected!==false) node.dispatchEvent?.(new PointerEvent("pointerup",{...opts,buttons:0}));
    if (node.isConnected!==false&&isVisible(node)&&reasoningEffortStatus()!=="high") node.click();
  }
  // nl.json: the current native effort control is a power slider, not
  // a menu of named effort options. The visible row handles keyboard input;
  // the hidden Radix thumb exposes its current ordinal.
  function readReasoningSlider(menu) {
    if (!menu) return null;
    const rows=[...menu.querySelectorAll("[data-reasoning-slider='true']")].filter(n=>effortOptionEnabled(n,menu));
    if(rows.length!==1) return null;
    const row=rows[0], roots=[...row.querySelectorAll("[data-model-picker-power-slider]")];
    // Legacy layout: the visible row wraps the slider. change(1).json:
    // the power-slider root wraps the track, which wraps the visible row.
    // Keep the original descendant lookup; accept the nearest enclosing
    // root only inside the same owned popup and with no competing root.
    const enclosing=row.closest?.("[data-model-picker-power-slider]");
    if(roots.length>1 || (roots.length && enclosing)) return null;
    const root=roots[0] || enclosing;
    if(!root || (enclosing && (!menu.contains(enclosing) || !effortOptionEnabled(enclosing,menu)))) return null;
    const layout=enclosing?"enclosing-root":"nested-root";
    const tracks=[...root.querySelectorAll("[data-orientation='horizontal'][data-locked]")];
    const thumbs=[...root.querySelectorAll("[aria-valuemin][aria-valuemax][aria-valuenow]")];
    if(tracks.length!==1||thumbs.length!==1) return null;
    const track=tracks[0],thumb=thumbs[0];
    const min=Number(thumb.getAttribute("aria-valuemin")),max=Number(thumb.getAttribute("aria-valuemax")),now=Number(thumb.getAttribute("aria-valuenow"));
    if(![min,max,now].every(Number.isInteger)||min!==0||max<2||max>4||now<min||now>max) return null;
    const dots=[...track.querySelectorAll("span[data-selected]")];
    const selected=dots.filter(n=>n.getAttribute("data-selected")==="true");
    const locked=track.getAttribute("data-locked")!=="false"||!effortOptionEnabled(track,menu);
    const oneSelected=selected.length===1&&dots[now-min]===selected[0];
    // The enclosing-root variant uses a filled progress prefix rather
    // than a single selected dot. Verify every dot against the ARIA value.
    const filledPrefix=layout==="enclosing-root" && selected.length===now-min+1
      && dots.every((dot,index)=>dot.getAttribute("data-selected")===(index<=now-min?"true":"false"));
    const dotsVerified=dots.length===max-min+1 && (oneSelected||filledPrefix);
    return {row,root,track,thumb,min,max,now,dots,locked,layout,dotsVerified,
      dotMode:dotsVerified?(filledPrefix&&!oneSelected?"filled-prefix":"single-selected"):"unverified"};
  }
  function reasoningSliderKey(node,key) {
    for(const type of ["keydown","keyup"]) node.dispatchEvent(new KeyboardEvent(type,{key,code:key,bubbles:true,cancelable:true,composed:true}));
  }
  function reasoningSliderPointer(dot) {
    const r=dot.getBoundingClientRect();
    if(r.width<=0||r.height<=0) return false;
    const opts={bubbles:true,cancelable:true,composed:true,button:0,pointerId:1,pointerType:"mouse",isPrimary:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2};
    dot.dispatchEvent(new PointerEvent("pointerdown",{...opts,buttons:1}));
    if(dot.isConnected!==false) dot.dispatchEvent(new PointerEvent("pointerup",{...opts,buttons:0}));
    return true;
  }
  function sliderDebugState(slider) {
    return slider?{min:slider.min,max:slider.max,now:slider.now,locked:slider.locked,dots:slider.dots.length,dotsVerified:slider.dotsVerified,layout:slider.layout,dotMode:slider.dotMode}:null;
  }
  async function selectHighFromSlider(picker,menu,before,valid,trace) {
    const owns=()=>valid()&&getReasoningPicker()===picker&&ownedReasoningMenu(picker,before)===menu;
    const actions=[];
    reasoningPreference.sliderActions=actions;
    const read=()=>owns()?readReasoningSlider(menu):null;
    const waitChange=async(initial)=>{
      for(let i=0;i<10;i++){
        await wait(100);
        if(!valid()) return false;
        if(reasoningEffortStatus()==="high") return true;
        const next=read();
        if(!next) return false;
        if(next.now!==initial.now) {await wait(180);return valid();}
      }
      return false;
    };
    // Ordinal 2 is a plausible High in the three-stop layout, but never
    // assume that any ordinal is High. Walk one stop at a time and verify
    // the actual picker value. In a longer layout stop at High, not Extra High.
    for(let step=0;step<6;step++){
      if(!valid()) return false;
      if(reasoningEffortStatus()==="high") return true;
      const s=read();
      if(!s||s.locked) {reasoningPreference.stage="slider-unavailable";return false;}
      const effort=picker.getAttribute("data-selected-reasoning-effort");
      const direction=/^(?:extra[-_ ]?high|xhigh)$/i.test(effort||"")?-1:1;
      const target=s.now+direction;
      if(target<s.min||target>s.max) {reasoningPreference.stage="slider-high-not-confirmed";return false;}
      const key=direction>0?"ArrowRight":"ArrowLeft";
      reasoningPreference.stage="slider-key";
      actions.push({method:"row-key",from:s.now,to:target,key});
      s.row.focus?.({preventScroll:true});
      reasoningSliderKey(s.row,key);
      if(await waitChange(s)) continue;
      const retry=read();
      if(!retry||retry.locked||retry.now!==s.now) {reasoningPreference.stage="slider-interrupted";return false;}
      reasoningPreference.stage="slider-thumb-key";
      actions.push({method:"thumb-key",from:s.now,to:target,key});
      reasoningSliderKey(retry.thumb,key);
      if(await waitChange(retry)) continue;
      const current=read();
      if(!current||current.locked||current.now!==s.now||!current.dotsVerified) {reasoningPreference.stage="slider-no-progress";return false;}
      const dot=current.dots[target-current.min];
      if(!effortOptionEnabled(dot,menu)) {reasoningPreference.stage="slider-dot-unavailable";return false;}
      reasoningPreference.stage="slider-pointer";
      actions.push({method:"dot-pointer",from:s.now,to:target});
      if(!reasoningSliderPointer(dot)) {reasoningPreference.stage="slider-dot-unavailable";return false;}
      if(await waitChange(current)) continue;
      // Some native handlers use click rather than pointerup. Recheck state
      // so a delayed native update cannot cause a second step.
      const clickState=read();
      if(!clickState||clickState.locked||clickState.now!==s.now||!clickState.dotsVerified) {reasoningPreference.stage="slider-interrupted";return false;}
      const liveDot=clickState.dots[target-clickState.min];
      if(!effortOptionEnabled(liveDot,menu)) return false;
      reasoningPreference.stage="slider-dot-click";
      actions.push({method:"dot-click",from:s.now,to:target});
      liveDot.click();
      if(!await waitChange(clickState)) {reasoningPreference.stage="slider-no-progress";return false;}
    }
    reasoningPreference.stage="slider-high-not-confirmed";
    return false;
  }

  // Capture only native picker/menu structure while the popup exists. Never
  // serialize page HTML, composer drafts, conversation text, cookies or URLs.
  const EFFORT_DEBUG_VALUES=/^(?:high|extra[ -]high|medium|low|instant|standard|extended|thinking|think|reasoning|reasoning effort|thinking effort|select chatgpt model|select thinking effort|select reasoning effort|fast|balanced|deep|pro|work|agent|auto|smart|quick|models|model|effort|true|false|open|closed|checked|unchecked|indeterminate|selected|unselected|active|inactive|horizontal|vertical|menu|menuitem|menuitemradio|listbox|option|radio|slider|button|group|presentation|none|dialog|tooltip|separator|default|radio-group|top|bottom|left|right|start|end|center|inline|expanded|collapsed|-?\d{1,2})$/i;
  function effortDebugValue(value) {
    const text=normalizeText(value);
    return !text?"":EFFORT_DEBUG_VALUES.test(text)||HIGH_EFFORT_LABEL.test(text)||/^GPT-[0-9](?:\.[0-9]{1,2})?(?: (?:Instant|Thinking|Think|Pro|Mini|High|Medium|Low))?$/i.test(text)?text:"[redacted]";
  }
  function effortDebugHtml(root) {
    let budget=320,cut=false;
    const escape=v=>String(v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
    // Preserve relationships via synthetic local IDs, never original IDs.
    const ids=new Map();
    const idFor=v=>{if(!ids.has(v)) ids.set(v,"local-"+(ids.size+1));return ids.get(v);};
    function visit(node,depth) {
      if (!node||budget--<=0||depth>22) {cut=true;return "";}
      if (node.nodeType===3) return escape(effortDebugValue(node.nodeValue));
      if (node.nodeType!==1) return "";
      const tag=String(node.tagName||"").toLowerCase();
      if (!/^(?:div|span|button|ul|ol|li|label|section|p|small|strong|b|em|i|svg|path|use|hr|h[1-6]|input|a)$/.test(tag)) return "<redacted-element/>";
      if (node.matches?.("input,textarea,[contenteditable='true'],[data-composer-markdown],[data-rail-chat-transcript],[data-dil-response],[data-markdown-text-style]")) return "<redacted-element/>";
      const attrs=[];
      for(const attr of [...(node.attributes||[])].slice(0,64)) {
        const name=attr.name.toLowerCase(),value=attr.value;
        if (/^(?:id|aria-controls|aria-labelledby|aria-describedby|aria-activedescendant)$/.test(name)) {
          attrs.push(name+'="'+escape(String(value).split(/\s+/).filter(Boolean).map(idFor).join(" "))+'"');
        } else if (/^(?:aria-[a-z-]+|data-[a-z0-9_-]+|role|tabindex|disabled|hidden|inert|type)$/.test(name)) {
          attrs.push(name+'="'+escape(effortDebugValue(value))+'"');
        } else if (name==="class") {
          const safe=String(value).split(/\s+/).filter(s=>/^(?:flex|grid|contents|relative|absolute|fixed|hidden|truncate|sr-only|cursor-pointer|cursor-interaction|items-center|justify-between|select-none|min-w-0|pointer-events-none|pointer-events-auto)$/.test(s));
          if(safe.length) attrs.push('class="'+safe.join(" ")+'"');
        }
      }
      attrs.push('data-cqs-debug-visible="'+Boolean(isVisible(node))+'"');
      if(tag==="svg"||tag==="path"||tag==="use") return "<"+tag+" "+attrs.join(" ")+"/>";
      const children=[...(node.childNodes||[])].map(n=>visit(n,depth+1)).join("");
      return "<"+tag+" "+attrs.join(" ")+">"+children+"</"+tag+">";
    }
    const html=visit(root,0);
    return {html:html.slice(0,28000),truncated:cut||html.length>28000};
  }
  function effortDebugSnapshot(picker,menu,before,stage) {
    try {
      const popups=visibleReasoningMenus().filter(n=>!before.includes(n));
      const roots=[...new Set([menu,...popups].filter(Boolean))].slice(0,4);
      const candidates=menu?[...new Set([...menu.querySelectorAll(EFFORT_ROW),...menu.querySelectorAll("span")])].filter(n=>{
        const val=normalizeText(n.textContent);
        return exactHighLabel(n)||n.matches?.("[role='menuitemradio']")||/^(?:extra[ -]high|medium|low|instant)$/i.test(val);
      }):[];
      return {stage,atMs:Date.now(),effort:effortDebugValue(picker?.getAttribute("data-selected-reasoning-effort")),
        expanded:picker?.getAttribute("aria-expanded")==="true",popupCount:popups.length,modelPickerLists:activeModelPickerLists(menu).length,slider:sliderDebugState(readReasoningSlider(menu)),
        picker:picker?effortDebugHtml(picker):null,popups:roots.map(n=>({owned:n===menu,...effortDebugHtml(n)})),
        candidates:candidates.slice(0,32).map(n=>({tag:String(n.tagName||"unknown"),label:effortDebugValue(n.textContent),
          ariaLabel:effortDebugValue(n.getAttribute("aria-label")),role:effortDebugValue(n.getAttribute("role")),
          visible:isVisible(n),enabled:effortOptionEnabled(n,menu),exactHigh:exactHighLabel(n),checked:effortDebugValue(n.getAttribute("aria-checked")),
          leaf:n.childElementCount===0,semanticRow:n.matches?.(EFFORT_ROW)===true})),candidateCount:candidates.length};
    } catch (_) {return {stage,captureFailed:true};}
  }
  function recordEffortFailure(trace) {
    reasoningPreference.lastFailure={schema:"cqs.reasoning.diagnostics.v1",stage:reasoningPreference.stage,snapshots:trace,sliderActions:reasoningPreference.sliderActions.slice(0,24)};
    // Also save failures from idle drafts with no active queue. Existing
    // Export diagnostics actions retrieve this same redacted report.
    try {captureQueueDiagnostic("reasoning-selection-failed","reasoning-high-unavailable","reasoning-selection");} catch (_) {}
    console.warn("[CQS] reasoning selection failed: "+reasoningPreference.stage);
  }

  async function selectHighReasoningEffort() {
    const valid=reasoningOperationGuard();
    let picker=getReasoningPicker();
    if (!picker || reasoningReady()) return reasoningReady();
    if (!valid()||isDisabled(picker)||picker.getAttribute("aria-expanded")==="true") return false;
    const before=visibleReasoningMenus();
    if (before.length || document.querySelector("[role='dialog'][aria-modal='true'],[role='alertdialog']")) return false;
    reasoningPreference.stage="opening";
    reasoningPreference.sliderActions=[];
    const trace=[effortDebugSnapshot(picker,null,before,"before-open")];
    let lastMenu=null,completed=false,modelListSeen=false,modelSubviewRetried=false;
    try {
      // Radix menu triggers may open on pointerdown rather than click.
      picker.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,cancelable:true,button:0,buttons:1,pointerId:1,pointerType:"mouse",isPrimary:true}));
      await wait(120);
      if (!valid()) return false;
      if (getReasoningPicker()===picker && picker.getAttribute("aria-expanded")!=="true" && !visibleReasoningMenus().length) picker.click();
      let start=Date.now();
      while (Date.now()-start<3000) {
        if (!valid()||getReasoningPicker()!==picker) return reasoningReady();
        const menu=ownedReasoningMenu(picker,before);
        if (menu) {
          reasoningPreference.stage="finding-high";
          if(activeModelPickerLists(menu).length) modelListSeen=true;
          if (lastMenu!==menu) {
            lastMenu=menu;
            if(trace.length<3) trace.push(effortDebugSnapshot(picker,menu,before,"menu-open"));
          }
          const slider=readReasoningSlider(menu);
          if(slider) {
            trace.push(effortDebugSnapshot(picker,menu,before,"slider-start"));
            const ok=await selectHighFromSlider(picker,menu,before,valid,trace);
            if(ok) {
              await wait(180);
              completed=valid()&&reasoningEffortStatus()==="high";
              reasoningPreference.stage=completed?"verified-high":"verification-failed";
            }
            return completed;
          }
          const high=findHighReasoningOption(menu);
          if (!high && !modelSubviewRetried) {
            const selected=selectedReasoningModelRow(menu);
            if(selected) {
              modelSubviewRetried=true;
              reasoningPreference.stage="return-from-model-list";
              trace.push(effortDebugSnapshot(picker,menu,before,"return-from-model-list"));
              selected.click();
              await wait(250);
              if(!valid()) return false;
              // Selecting the same model may either reveal the effort panel
              // in place or close the popup and remount the native trigger.
              picker=getReasoningPicker();
              if(!picker || isDisabled(picker)) return false;
              if(picker.getAttribute("aria-expanded")!=="true" && !visibleReasoningMenus().length) {
                picker.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,cancelable:true,button:0,buttons:1,pointerId:1,pointerType:"mouse",isPrimary:true}));
                await wait(120);
                if(!valid()) return false;
                if(getReasoningPicker()===picker && picker.getAttribute("aria-expanded")!=="true" && !visibleReasoningMenus().length) picker.click();
              }
              start=Date.now();
              continue;
            }
          }
          if (high) {
            reasoningPreference.stage="activating-high";
            trace.push(effortDebugSnapshot(picker,menu,before,"before-click"));
            activateHighLabel(high);
            const verified=Date.now();
            while (Date.now()-verified<3000) {
              if (!valid()) return false;
              if (reasoningEffortStatus()==="high") {
                await wait(180);
                const ok=valid()&&reasoningEffortStatus()==="high";
                reasoningPreference.stage=ok?"verified-high":"verification-failed";
                completed=ok;
                return ok;
              }
              await wait(120);
            }
            reasoningPreference.stage="verification-failed";
            return false;
          }
        }
        await wait(120);
      }
      reasoningPreference.stage=reasoningPreference.stage==="finding-high"?(modelListSeen?"model-list-high-not-exposed":"high-option-not-found"):"popup-not-found";
      return false;
    } finally {
      if(!completed) {
        if(reasoningPreference.stage==="opening"||reasoningPreference.stage==="finding-high"||reasoningPreference.stage==="activating-high") reasoningPreference.stage="interrupted";
        // Snapshot BEFORE Escape removes the popup. Keep the last failure
        // even after a later successful selection or manual export.
        const currentMenu=ownedReasoningMenu(picker,before);
        trace.push(effortDebugSnapshot(picker,currentMenu,before,reasoningPreference.stage));
        recordEffortFailure(trace.slice(0,5));
      }
      // A slider may select High while remounting the trigger and keeping
      // the menu open. Re-resolve the live owned menu before each action.
      if(valid() && !reasoningMenuClosed()) {
        const closed=await closeReasoningMenu(valid,before,picker);
        if(!closed && valid()) {
          reasoningPreference.stage="menu-close-unconfirmed";
          trace.push(effortDebugSnapshot(getReasoningPicker(),linkedReasoningMenu(getReasoningPicker(),before),before,reasoningPreference.stage));
          recordEffortFailure(trace.slice(-5));
        }
      }
    }
  }
  async function ensureHighReasoningEffort() {
    if (reasoningPreference.pending) await reasoningPreference.pending;
    if (currentModelAllowed()) return currentModelReady();
    if (reasoningReady()) return true;
    if (reasoningPreference.pending) return reasoningPreference.pending;
    const task=(async()=>{
      const valid=reasoningOperationGuard();
      const picker=getReasoningPicker();
      // Retry with High already set must finish dismissal, not skip it.
      // A linked menu left open at Medium can also be closed and reopened.
      if(picker?.getAttribute("aria-expanded")==="true") {
        if(!await closeReasoningMenu(valid)) {
          if(valid()) {
            reasoningPreference.stage="menu-close-unconfirmed";
            recordEffortFailure([effortDebugSnapshot(getReasoningPicker(),linkedReasoningMenu(getReasoningPicker()),[],reasoningPreference.stage)]);
          }
          return false;
        }
      }
      if(!valid()) return false;
      if(reasoningReady()) {reasoningPreference.stage="verified-high-closed";return true;}
      await selectHighReasoningEffort();
      // The inner selection's return value can predate its finally block
      // or a trigger remount. Only the live closed state counts as success.
      const ok=valid()&&reasoningReady();
      if(ok) reasoningPreference.stage="verified-high-closed";
      return ok;
    })().catch(()=>false);
    reasoningPreference.pending=task;
    try {return await task;} finally {if(reasoningPreference.pending===task) reasoningPreference.pending=null;}
  }
  async function requireHighReasoningEffort() {
    if (!(await ensureHighReasoningEffort()) || !reasoningReady()) throw new Error("High reasoning effort could not be confirmed; queue and draft preserved.");
  }
  function maintainHighOnNewDraft() {
    if (!state.initialized||state.running||state.scheduledSendActive||state.scopeSwitching||state.rolloverRecovering||state.rolloverId||state.rolloverJournal?.id
      ||state.useCurrentModel||state.queue.length||getConversationId()||normalizeText(getComposerText())||getComposerWaitReason()
      ||reasoningPreference.pending||Date.now()-reasoningPreference.lastIdleAttempt<15000
      || (reasoningEffortStatus()!=="not-high" && !(reasoningEffortStatus()==="high" && !reasoningMenuClosed()))) return;
    reasoningPreference.lastIdleAttempt=Date.now();
    void ensureHighReasoningEffort();
  }

  function isAttachmentPreviewControl(button) {
    if (!button) return false;
    const testid = String(button.dataset?.testid || button.getAttribute?.("data-testid") || "");
    if (/composer-plus/i.test(testid)) return false;

    const label = normalizeText([
      button.getAttribute?.("aria-label") || "",
      button.getAttribute?.("title") || "",
      button.textContent || "",
      testid,
    ].join(" ")).toLowerCase();

    if (/(remove|delete|close|dismiss|preview|crop|replace|edit image|open image|移除|刪除|删除|關閉|关闭|預覽|预览|裁切|替換|替换|編輯圖片|编辑图片)/i.test(label)) return true;

    try {
      return Boolean(button.closest([
        "[data-testid*='attachment-preview']",
        "[data-testid*='file-preview']",
        "[data-testid*='image-preview']",
        "[data-testid*='attachment-chip']",
        "[class*='attachment-preview']",
        "[class*='file-preview']",
        "[class*='image-preview']",
      ].join(",")));
    } catch (_) {
      return false;
    }
  }

  function getQueueAnchorButton() {
    const root = getComposerRoot();
    const input = getComposerInput();
    if (!root || !input) return null;

    const stableAnchor = byBottomMostVisible([
      "button[data-testid='composer-plus-btn']",
      "button[data-testid='composer-plus-button']",
      "button[aria-label='Add files and more']",
      "button[aria-label*='Add files']",
      "button[aria-label*='新增檔案']",
      "button[aria-label*='添加文件']",
    ], root);
    if (stableAnchor?.parentElement && !isAttachmentPreviewControl(stableAnchor)) return stableAnchor;

    const inputRect = input.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();
    const buttons = [...root.querySelectorAll("button")]
      .filter((button) => button.dataset.cqsQueueButton !== "1" && isVisible(button) && !isAttachmentPreviewControl(button))
      .map((button) => {
        const rect = button.getBoundingClientRect();
        const label = normalizeText([
          button.getAttribute("aria-label") || "",
          button.getAttribute("title") || "",
          button.textContent || "",
          button.dataset?.testid || "",
        ].join(" ")).toLowerCase();
        return { button, rect, label };
      })
      .filter(({ rect }) => rect.bottom >= rootRect.top && rect.top <= rootRect.bottom);

    const looksLikeAddControl = ({ label }) => (
      /composer-plus/i.test(label)
      || /^\s*\+\s*$/.test(label)
      || /(?:^|\s)(?:add|attach|upload|plus|新增|加入|附加|上傳|添加|上传)(?:\s|$)/i.test(label)
    );

    const sameComposerRow = ({ rect }) => (
      rect.left <= inputRect.left + 112
      && rect.top >= inputRect.top - 16
      && rect.bottom >= inputRect.bottom - 72
    );

    const leftTool = buttons
      .filter(looksLikeAddControl)
      .filter(sameComposerRow)
      .sort((a, b) => b.rect.left - a.rect.left)[0]?.button;
    if (leftTool?.parentElement) return leftTool;

    return buttons
      .filter(sameComposerRow)
      .sort((a, b) => b.rect.left - a.rect.left)[0]?.button || null;
  }

  // Preserve paragraph boundaries in the native plain-text editor.
  // Unknown widgets are not silently omitted.
  function plainEditorText(root) {
    if(!root?.childNodes) return null;
    const blocks=new Set(["P","DIV","PRE","BLOCKQUOTE","LI","UL","OL"]);
    const inline=new Set(["SPAN","STRONG","B","EM","I","U","S","CODE","A","MARK","DEL","INS"]);
    function walk(node,isRoot=false) {
      if(node.nodeType===3) return String(node.nodeValue||"");
      if(node.nodeType!==1) return null;
      const tag=String(node.tagName||"").toUpperCase();
      if(!isRoot && node.getAttribute?.("contenteditable")==="false") return null;
      if(!isRoot && tag==="BR") return node.classList?.contains("ProseMirror-trailingBreak")?"":"\n";
      if(!isRoot && !blocks.has(tag)&&!inline.has(tag)) return null;
      let value="",previousBlock=false,hasPrevious=false;
      for(const child of [...(node.childNodes||[])]) {
        const part=walk(child);
        if(part===null) return null;
        const block=child.nodeType===1&&blocks.has(String(child.tagName||"").toUpperCase());
        if(hasPrevious&&(block||previousBlock)) value+="\n";
        value+=part;previousBlock=block;hasPrevious=true;
      }
      return value;
    }
    return walk(root,true);
  }

  let composerWriteMethod="none";
  function readComposerInputText(input) {
    if(!input) return "";
    if("value" in input) return input.value||"";
    if(input.matches?.(".ProseMirror,[data-composer-markdown]")) {
      const structured=plainEditorText(input);
      if(structured!==null) return structured;
    }
    return input.innerText||input.textContent||"";
  }

  // Empty non-editable caret/spellcheck decorations are not attachments.
  // Require exact normalized raw AND rendered text for this exception.
  const COMPOSER_PAYLOAD_SELECTOR="img,video,audio,iframe,object,embed,canvas,input,textarea,select,button,[data-attachment-id],[data-file-id],[data-testid*='attachment' i],[data-testid*='file-preview' i],[data-testid*='image-preview' i]";
  // An inline geometric icon (including an icon in a noneditable decoration)
  // is not an attachment. SVG image/text/foreignObject/use/script and linked
  // resources are deliberately excluded. Do not mutate the native editor.
  const EDITOR_ICON_TAGS=new Set(["SVG","G","PATH","CIRCLE","ELLIPSE","RECT","LINE","POLYLINE","POLYGON","DEFS","CLIPPATH","MASK","LINEARGRADIENT","RADIALGRADIENT","STOP"]);
  function geometricEditorIcon(node) {
    if(!node || node.nodeType!==1 || String(node.tagName||"").toUpperCase()!=="SVG") return false;
    function shape(n,root=false) {
      if(n.nodeType===3) return !normalizeText(n.nodeValue);
      if(n.nodeType!==1 || !EDITOR_ICON_TAGS.has(String(n.tagName||"").toUpperCase())
        || (n.namespaceURI && n.namespaceURI!=="http://www.w3.org/2000/svg")
        || normalizeText(n.textContent) || normalizeText(n.innerText)
        || n.getAttribute?.("aria-label") || n.getAttribute?.("aria-labelledby")
        || n.getAttribute?.("title") || n.getAttribute?.("tabindex")!=null
        || n.getAttribute?.("role") && !/^(?:presentation|none|img)$/.test(n.getAttribute("role"))) return false;
      for(const a of [...(n.attributes||[])]) {
        const name=String(a.name||"").toLowerCase(),value=String(a.value||"");
        if(/^on|href|src|attachment|file-id|file-preview|image-preview|upload|data-action|data-interactive|aria-controls|aria-expanded|aria-pressed/.test(name)
          || /(?:url\s*\(\s*['"]?\s*(?!#)|javascript:|data:)/i.test(value)) return false;
      }
      return [...(n.childNodes||[])].every(child=>shape(child));
    }
    return shape(node,true);
  }
  function emptyEditorDecoration(node) {
    if(String(node?.tagName||"").toUpperCase()==="SVG") return geometricEditorIcon(node);
    if(!node || node.nodeType!==1 || !/^(?:SPAN|DIV|BR|WBR)$/.test(String(node.tagName||"").toUpperCase())
      || normalizeText(node.textContent) || normalizeText(node.innerText) || node.shadowRoot
      || node.getAttribute?.("aria-label") || node.getAttribute?.("title")
      || node.getAttribute?.("tabindex")!=null
      || node.getAttribute?.("role") && !/^(?:presentation|none)$/.test(node.getAttribute("role"))
      || node.querySelector?.(COMPOSER_PAYLOAD_SELECTOR)) return false;
    if([...(node.attributes||[])].some(a=>/attachment|file-id|file-preview|image-preview|upload|href|src|onclick/i.test(a.name))) return false;
    for(const child of [...(node.childNodes||[])]) {
      if(child.nodeType===3 && !normalizeText(child.nodeValue)) continue;
      if(!emptyEditorDecoration(child)) return false;
    }
    return true;
  }

  function composerEmbeddedEvidence(input) {
    const payload=input?.querySelector?.(COMPOSER_PAYLOAD_SELECTOR);
    if(payload) return {blocked:"payload",node:payload,decorations:0};
    const nodes=input?.querySelectorAll ? [...input.querySelectorAll("[contenteditable='false']")]
      : input?.querySelector?.("[contenteditable='false']")?[input.querySelector("[contenteditable='false']")]:[];
    const icons=[...(input?.querySelectorAll?.("svg")||[])].filter(n=>String(n.tagName||"").toUpperCase()==="SVG");
    const badIcon=icons.find(n=>!geometricEditorIcon(n));
    if(badIcon) return {blocked:"svg-content",node:badIcon,decorations:0,icons:icons.length};
    const bad=nodes.find(n=>!emptyEditorDecoration(n));
    return {blocked:bad?"noneditable-content":"",node:bad||null,decorations:nodes.length+icons.length,icons:icons.length};
  }

  // Firefox may introduce rendered line breaks inside an editor text node.
  // Exact normalized raw text plus the same visible non-whitespace
  // characters is sufficient; whitespace-stripped equality alone is not.
  function composerComparisonMethod(expected,input=getComposerInput()) {
    if(!input) return "";
    const wanted=normalizeText(expected);
    if(!wanted) return "";
    const rich=!("value" in input) && input.matches?.(".ProseMirror,[data-composer-markdown]");
    if(!rich) return normalizeText(readComposerInputText(input))===wanted?"primary":"";
    const embedded=composerEmbeddedEvidence(input);
    if(embedded.blocked) return "";
    // Require agreement of every representation on non-whitespace
    // characters, and one exact normalized representation for word boundaries.
    const compact=v=>String(v||"").replace(/\s+/g,"");
    const rendered=input.innerText,raw=input.textContent,letters=compact(expected);
    if(typeof rendered!=="string"||!normalizeText(rendered)||compact(rendered)!==letters
      ||typeof raw!=="string"||compact(raw)!==letters) return "";
    if(embedded.decorations) {
      // Never accept a non-editable decoration on compact equality alone.
      return normalizeText(rendered)===wanted && normalizeText(raw)===wanted
        ?"dual-text-with-empty-decorations":"";
    }
    if(normalizeText(readComposerInputText(input))===wanted) return "primary";
    if(normalizeText(raw)===wanted) return "raw-with-rendered-whitespace-check";
    return "";
  }

  function composerTextMatches(expected) {
    return Boolean(composerComparisonMethod(expected));
  }

  function composerMismatchDiagnostic(expected) {
    const input=getComposerInput(),actual=readComposerInputText(input),wanted=String(expected||"");
    const a=normalizeText(actual),b=normalizeText(wanted);
    const embedded=composerEmbeddedEvidence(input);
    let at=0;while(at<Math.min(a.length,b.length)&&a[at]===b[at])at++;
    const shape=s=>({length:s.length,lines:s.split(/\r\n?|\n/).length,normalizedLength:normalizeText(s).length});
    return {method:composerWriteMethod,expected:shape(wanted),actual:shape(actual),firstDifference:a===b?-1:at,
      renderedMatches:normalizeText(input?.innerText)===b,rawMatches:normalizeText(input?.textContent)===b,
      structuredAvailable:plainEditorText(input)!==null,
      embeddedBlock:embedded.blocked,embeddedTag:embedded.node?String(embedded.node.tagName||"").toUpperCase().slice(0,32):"",
      emptyDecorationCount:embedded.decorations,inlineSvgCount:embedded.icons||0,
      embeddedNodeShape:embedded.node?{attributeNames:[...(embedded.node.attributes||[])].map(a=>String(a.name||"").slice(0,48)).slice(0,32),childTags:[...(embedded.node.children||[])].map(n=>String(n.tagName||"").toUpperCase().slice(0,32)).slice(0,24),parentTags:(()=>{const tags=[];for(let n=embedded.node.parentElement;n&&n!==input&&tags.length<5;n=n.parentElement)tags.push(String(n.tagName||"").toUpperCase().slice(0,32));return tags;})()}:null,
      comparisonMethod:composerComparisonMethod(expected,input)||"mismatch",
      renderedNonWhitespaceMatches:String(input?.innerText||"").replace(/\s+/g,"")===wanted.replace(/\s+/g,""),
      childTags:[...(input?.children||[])].slice(0,32).map(n=>String(n.tagName||"").toUpperCase()).filter(n=>/^(?:P|DIV|BR|SPAN|PRE|BLOCKQUOTE|LI|UL|OL|STRONG|B|EM|I|U|S|CODE|A|MARK|DEL|INS)$/.test(n))};
  }

  function getComposerText() {
    return readComposerInputText(getComposerInput());
  }

  function setComposerText(text) {
    const input=getComposerInput();
    const value=String(text??"");
    if(value && manualPasteBlocksComposer()) throw new Error(manualAttachmentGuardMessage);
    if(!input) throw new Error(tr("找不到 ChatGPT 輸入框。","The ChatGPT composer could not be found."));
    input.focus();
    if(input.isConnected===false||getComposerInput()!==input) throw new Error("The composer changed before insertion");
    composerWriteMethod="native-value";
    if("value" in input) {
      const proto=input instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
      const setter=Object.getOwnPropertyDescriptor(proto,"value")?.set;
      if(setter) setter.call(input,value);else input.value=value;
      input.dispatchEvent(new Event("input",{bubbles:true}));
      input.dispatchEvent(new Event("change",{bubbles:true}));
      return input;
    }
    const rich=input.matches?.(".ProseMirror,[data-composer-markdown]");
    const selection=window.getSelection();
    if(!selection) throw new Error("The composer changed before insertion");
    const range=document.createRange();
    range.selectNodeContents(input);
    selection.removeAllRanges();
    selection.addRange(range);
    if((document.activeElement && document.activeElement!==input && !input.contains?.(document.activeElement))
      || (selection.anchorNode&&input.contains&&!input.contains(selection.anchorNode))
      || (selection.focusNode&&input.contains&&!input.contains(selection.focusNode))) throw new Error("The composer changed before insertion");
    if(rich) {
      // Exactly one native editing transaction. Synthetic paste may invoke
      // transformations or an asynchronous second insertion. Never write
      // innerHTML or dispatch an additional input after the native command.
      composerWriteMethod="native-plain-text";
      if(typeof document.execCommand!=="function") throw new Error("The composer changed before submission: native plain text insertion unavailable");
      document.execCommand(value?"insertText":"delete",false,value||undefined);
      return input;
    }
    composerWriteMethod="exec-command";
    if(typeof document.execCommand==="function") document.execCommand(value?"insertText":"delete",false,value||undefined);
    else {
      input.textContent=value;
      input.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:value?"insertText":"deleteContentBackward",data:value}));
    }
    return input;
  }


  // BEGIN CQS MANUAL PASTE POLICY (pure helpers covered by regression test)
  function classifyManualPaste(clipboard) {
    if (!clipboard || (clipboard.files?.length || 0) > 0
      || [...(clipboard.items || [])].some(item => item.kind === "file")
      || [...(clipboard.types || [])].includes("Files")) return null;
    const text = clipboard.getData("text/plain");
    if (typeof text !== "string" || !text.length) return null;
    const lines = text.split(/\r\n|\r|\n/).length;
    return { text, kind: text.length > 4000 || lines > 80 ? "file" : "text" };
  }
  
  function acceptsManualTextFile(input) {
    if (!input || input.disabled || input.isConnected === false
      || input.closest?.("[inert],[aria-disabled='true'],fieldset[disabled]")
      || (input.files?.length || 0) > 0) return false;
    const accepted = String(input.accept || "").toLowerCase().split(",").map(s => s.trim()).filter(Boolean);
    return !accepted.length || accepted.some(s => [".txt","text/plain","text/*","*/*"].includes(s));
  }
  
  function selectManualTextFileInput(roots) {
    const candidates = [...new Set(roots.filter(Boolean).flatMap(root => [...root.querySelectorAll("input[type='file']")]))];
    const eligible = candidates.filter(acceptsManualTextFile);
    return eligible.length === 1 ? eligible[0] : null;
  }
  // END CQS MANUAL PASTE POLICY

  // Volatile, tab-local backup. Never persist clipboard contents, include
  // them in diagnostics, or submit an attachment via the text-only queue.
  const manualPasteBackups = new Set();
  function manualAttachmentPresent() {
    const input=getComposerInput();
    const roots=[getComposerContainer(input),input?.closest("form[data-chatgpt-composer],form[data-thread-find-composer]")];
    const selectors="[data-testid*='attachment-preview'],[data-testid*='file-preview'],[data-testid*='image-preview'],[data-testid*='attachment-chip'],button[aria-label*='Remove attachment' i],button[aria-label*='Remove file' i]";
    return roots.filter(Boolean).some(root=>[...root.querySelectorAll(selectors)].some(isVisible)
      || [...root.querySelectorAll("input[type='file']")].some(node=>node.files?.length>0));
  }
  function manualPasteBlocksComposer() {
    const scope=getScopeKeyForLocation(),page=location.pathname;
    return [...manualPasteBackups].some(item=>item.scope===scope&&item.page===page)
      || manualAttachmentPresent();
  }
  const manualAttachmentGuardMessage="An unqueued attachment is already in the composer or a pasted file needs review. Send or remove it manually, then dismiss the paste backup before retrying the queue.";

  function retainManualPasteFile(file, input) {
    const item={scope:getScopeKeyForLocation(),page:location.pathname};
    const panel=document.createElement("section");
    panel.id="cqs-paste-"+Date.now()+"-"+manualPasteBackups.size;
    panel.className="cqs-paste-backup";
    panel.setAttribute("role","status");
    ownedUi.add(panel);
    const summary=document.createElement("strong");
    summary.textContent="Long paste: "+file.name+" ("+file.size.toLocaleString()+" bytes)";
    const status=document.createElement("div");
    status.textContent="TXT ready locally. Save the file and attach it using ChatGPT's + button.";
    const save=document.createElement("button");
    save.type="button";save.textContent="Save TXT";
    save.addEventListener("click",event=>{
      if(!event.isTrusted)return;
      const url=URL.createObjectURL(file);
      const link=document.createElement("a");
      link.href=url;link.download=file.name;
      document.documentElement.appendChild(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
      status.textContent="Save requested. Attach the TXT with ChatGPT's + button if it is not already attached.";
    });
    const done=document.createElement("button");
    done.type="button";done.textContent="Dismiss backup";
    done.addEventListener("click",event=>{
      if(!event.isTrusted)return;
      if(!window.confirm("Dismiss this local paste backup? First make sure the TXT was saved or attached as intended. ChatQueue will not send the file."))return;
      manualPasteBackups.delete(item);panel.remove();renderUi();requestAutoRun();
    });
    panel.append(summary,status,save,done);
    document.documentElement.appendChild(panel);
    manualPasteBackups.add(item);
    // Only a uniquely scoped native file control can receive the File.
    // Do not fake a text paste, click Send, invoke an internal upload API,
    // change a global file input, or retry an uncertain upload.
    if(state.running||state.runPromise||state.scheduledSendActive||state.scopeSwitching
      ||state.rolloverRecovering||state.rolloverId||state.rolloverJournal?.id
      ||getComposerInput()!==input||getScopeKeyForLocation()!==item.scope||file.size>10*1024*1024)return;
    const target=selectManualTextFileInput([getComposerContainer(input),input.closest("form[data-chatgpt-composer],form[data-thread-find-composer]")]);
    if(!target||typeof DataTransfer!=="function")return;
    try {
      const transfer=new DataTransfer();
      transfer.items.add(file);
      target.files=transfer.files;
      if(target.files?.length!==1||target.files[0].name!==file.name||target.files[0].size!==file.size)return;
      target.dispatchEvent(new Event("change",{bubbles:true}));
      status.textContent="TXT passed to the native file control. Verify the attachment chip before sending. Save the local backup if it did not appear.";
    } catch (_) {
      status.textContent="Automatic attachment could not be confirmed. Check the composer before saving and attaching the TXT manually.";
    }
  }

  function onManualComposerPaste(event) {
    if(!event.isTrusted||event.defaultPrevented||!event.cancelable||isCqsUi(event.target))return;
    const input=getComposerInput();
    if(!input||input.disabled||input.readOnly||!input.contains(event.target)
      ||input.closest("[inert],[aria-disabled='true'],fieldset[disabled]")
      ||!(input.matches("#prompt-textarea,[data-composer-markdown],textarea[data-id='root']")
        ||input.closest("form[data-chatgpt-composer],form[data-thread-find-composer],[data-composer-surface-variant]")))return;
    let payload;
    try {payload=classifyManualPaste(event.clipboardData);}catch(_){return;}
    if(!payload)return;
    if(payload.kind==="file"){
      // Capture only after the complete original string is backed up.
      try {
        const file=new File([payload.text],"Pasted-text-"+Date.now()+".txt",{type:"text/plain",endings:"transparent"});
        retainManualPasteFile(file,input);
      } catch(_){return;}
      event.preventDefault();event.stopImmediatePropagation();
      return;
    }
    // Exactly one native editing transaction at the user's current selection.
    // Short paths, code and URLs are plain text, not a synthetic paste/file.
    if(typeof document.execCommand!=="function")return;
    if(!("value" in input)){
      const selection=window.getSelection();
      if(!selection?.rangeCount||!input.contains(selection.anchorNode)||!input.contains(selection.focusNode))return;
    }
    const before=readComposerInputText(input);
    let applied=false;
    try {applied=document.execCommand("insertText",false,payload.text)===true;}catch(_){}
    if(applied||readComposerInputText(input)!==before){
      event.preventDefault();event.stopImmediatePropagation();
    }
    // Native paste remains available when the plain insertion command is
    // unsupported and has made no edit; never delete or replace the draft.
  }

  function clearComposerText() {
    try {
      setComposerText("");
    } catch (_) {}
  }

  function splitMessages(raw) {
    return String(raw || "")
      .split(SPLIT_RE)
      .map((msg) => msg.trim())
      .filter(Boolean);
  }

  function shorten(text, max = 140) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    return clean.length > max ? `${clean.slice(0, max)}…` : clean;
  }

  function setTextIfChanged(element, value) {
    if (element && element.textContent !== value) element.textContent = value;
  }

  function syncRunTotal() {
    if (state.running) state.runTotal = state.runDone + queueRemainingSends(state.queue);
  }

  function markManagerDirty() {
    state.managerDirty = true;
  }

  function formatLocalDateTimeInput(epochMs) {
    const date = new Date(epochMs);
    const pad = (value) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function defaultScheduledEpoch() {
    const date = new Date(Date.now() + 5 * 60 * 1000);
    date.setSeconds(0, 0);
    if (date.getTime() < Date.now() + SCHEDULE_MIN_LEAD_MS) date.setMinutes(date.getMinutes() + 1);
    return date.getTime();
  }

  function getScheduleTimeZoneLabel() {
    let zone = "";
    try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (_) {}
    const offsetMinutes = -new Date().getTimezoneOffset();
    const sign = offsetMinutes >= 0 ? "+" : "-";
    const hours = Math.floor(Math.abs(offsetMinutes) / 60);
    const minutes = Math.abs(offsetMinutes) % 60;
    const offset = `UTC${sign}${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
    return zone ? `${zone} · ${offset}` : offset;
  }

  function formatScheduledDisplay(epochMs) {
    try {
      return new Intl.DateTimeFormat(globalThis.CQS_I18N?.isEnglish ? "en-US" : "zh-TW", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(epochMs));
    } catch (_) {
      return new Date(epochMs).toLocaleString();
    }
  }

  function scheduleReasonMessage(reason) {
    const key = String(reason || "");
    const messages = {
      "time-too-soon": tr("排定時間必須至少晚於現在幾秒鐘。", "The scheduled time must be at least a few seconds in the future."),
      "time-too-far": tr("目前最多可排定一年內的時間。", "Scheduled sends are currently limited to one year ahead."),
      "scope-mismatch": tr("聊天室已切換，請重新開啟定時設定。", "The conversation changed. Reopen the schedule panel."),
      "alarms-unavailable": tr("Firefox 定時排程 API 目前無法使用。", "Firefox's scheduling API is currently unavailable."),
      "alarm-create-failed": tr("Firefox 無法建立這次定時排程。", "Firefox could not create this scheduled send."),
      "already-firing": tr("這則定時訊息已開始發送，無法再取消。", "This scheduled message has already started sending and can no longer be canceled."),
      "not-found": tr("找不到這則定時訊息，可能已經送出或取消。", "This scheduled message no longer exists. It may already have been sent or canceled."),
    };
    return messages[key] || tr("定時發送設定失敗。", "Could not save the scheduled send.");
  }

  function ensureSchedulePanel() {
    let panel = getOwnedUi("cqs-schedule-panel");
    if (panel) return panel;

    panel = document.createElement("section");
    panel.id = "cqs-schedule-panel";
    ownedUi.add(panel);
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "false");
    panel.setAttribute("aria-label", tr("定時發送", "Scheduled send"));
    panel.innerHTML = `
      <div class="cqs-schedule-head">
        <div>
          <strong>${tr("定時發送", "Scheduled send")}</strong>
          <span>${tr("單次", "One-time")}</span>
        </div>
        <button type="button" class="cqs-schedule-close" data-cqs-schedule-action="close" aria-label="${tr("關閉", "Close")}">×</button>
      </div>
      <div class="cqs-schedule-hint">${tr("長按「加入佇列」可開啟。時間使用 Firefox／系統時鐘，通常由作業系統透過網路自動校時；不連接第三方時間伺服器。", "Long-press Add to queue to open this panel. Timing uses the Firefox/system clock, which is normally network-synchronized by your operating system; no third-party time server is contacted.")}</div>
      <label class="cqs-schedule-field">
        <span>${tr("要發送的內容", "Message to send")}</span>
        <textarea rows="3" data-cqs-schedule-text></textarea>
      </label>
      <label class="cqs-schedule-field">
        <span>${tr("發送時間", "Send at")}</span>
        <input type="datetime-local" step="60" data-cqs-schedule-time>
      </label>
      <div class="cqs-schedule-zone" data-cqs-schedule-zone></div>
      <div class="cqs-schedule-actions">
        <button type="button" data-cqs-schedule-action="close">${tr("取消", "Cancel")}</button>
        <button type="button" class="cqs-schedule-primary" data-cqs-schedule-action="create">${tr("設定定時發送", "Schedule send")}</button>
      </div>
      <div class="cqs-schedule-manager-hint">${tr("設定完成後會顯示在原本的佇列管理抽屜中，和一般佇列內容放在同一個位置。", "After scheduling, the message appears in the normal queue manager alongside regular queued messages.")}</div>
    `;
    document.body.appendChild(panel);

    panel.addEventListener("click", async (event) => {
    if (!event.isTrusted) return;
      const button = event.target?.closest?.("[data-cqs-schedule-action]");
      if (!button) return;
      const action = button.dataset.cqsScheduleAction;
      if (action === "close") {
        closeSchedulePanel();
        return;
      }
      if (action === "create") {
        await createScheduledSendFromPanel();
        return;
      }
    });

    return panel;
  }

  function positionSchedulePanel() {
    const panel = document.getElementById("cqs-schedule-panel");
    const button = document.getElementById("cqs-floating-button");
    if (!panel || panel.hidden || panel.closest("#cqs-manager") || !button) return;
    const rect = button.getBoundingClientRect();
    const width = Math.min(420, Math.max(300, window.innerWidth - 24));
    const left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.left + rect.width / 2 - width / 2));
    const bottom = Math.max(12, window.innerHeight - rect.top + 10);
    panel.style.width = `${width}px`;
    panel.style.left = `${left}px`;
    panel.style.bottom = `${bottom}px`;
  }

  function closeSchedulePanel() {
    const panel = document.getElementById("cqs-schedule-panel");
    if (panel) panel.hidden = true;
    state.schedulePanelOpen = false;
  }

  async function refreshScheduledItems(options = {}) {
    const scope=state.scopeKey;
    const response = await sendExtensionMessage({
      type: "CQS_SCHEDULE_LIST",
      scopeKey: scope,
    });
    if(scope!==state.scopeKey||scope!==getScopeKeyForLocation()) return state.scheduleItems;
    const items=Array.isArray(response?.items)?response.items:[];
    items.sort((a,b)=>Number(a?.scheduledAt||0)-Number(b?.scheduledAt||0));
    if(JSON.stringify(items)!==JSON.stringify(state.scheduleItems)) {state.scheduleItems=items;markManagerDirty();}
    if (options.render !== false) renderUi();
    return state.scheduleItems;
  }

  async function openSchedulePanel() {
    if (!state.initialized) return;
    if(manualPasteBlocksComposer()){showToast(manualAttachmentGuardMessage,{duration:8000});return;}
    if (!(await ensureQueueScopeReadyForInput())) {
      showToast(tr("聊天室正在切換，請稍候再設定定時發送。", "The conversation is switching. Wait a moment before scheduling."));
      return;
    }
    state.managerTab="automation";openManager(false);
    const panel = ensureSchedulePanel();
    ensureManager().querySelector("[data-cqs-schedule-editor]").appendChild(panel);
    panel.style.removeProperty("width");panel.style.removeProperty("left");panel.style.removeProperty("bottom");
    state.scheduleEditorScope=state.scopeKey;
    const text = getComposerText().trim();
    state.scheduleDraftSource = text;
    const textarea = panel.querySelector("[data-cqs-schedule-text]");
    const timeInput = panel.querySelector("[data-cqs-schedule-time]");
    const zone = panel.querySelector("[data-cqs-schedule-zone]");
    if (textarea) textarea.value = text;
    const minimum = formatLocalDateTimeInput(Date.now() + 60 * 1000);
    if (timeInput) {
      timeInput.min = minimum;
      if (!timeInput.value || new Date(timeInput.value).getTime() < Date.now() + SCHEDULE_MIN_LEAD_MS) {
        timeInput.value = formatLocalDateTimeInput(defaultScheduledEpoch());
      }
    }
    if (zone) zone.textContent = tr("時區：{zone}", "Time zone: {zone}", { zone: getScheduleTimeZoneLabel() });
    panel.hidden = false;
    state.schedulePanelOpen = true;
    positionSchedulePanel();
    await refreshScheduledItems();
    positionSchedulePanel();
    setTimeout(() => timeInput?.focus?.(), 0);
  }

  async function createScheduledSendFromPanel() {
    const panel = ensureSchedulePanel();
    const textarea = panel.querySelector("[data-cqs-schedule-text]");
    const timeInput = panel.querySelector("[data-cqs-schedule-time]");
    const createButton = panel.querySelector("[data-cqs-schedule-action='create']");
    const text = String(textarea?.value || "").trim();
    const scheduledAt = new Date(String(timeInput?.value || "")).getTime();
    if(state.scheduleEditorScope!==state.scopeKey||state.scopeKey!==getScopeKeyForLocation()) {closeSchedulePanel();showToast("Conversation changed. Open Add schedule again.");return;}
    if (!text) {
      showToast(tr("定時訊息沒有內容。", "The scheduled message is empty."));
      textarea?.focus?.();
      return;
    }
    if (!Number.isFinite(scheduledAt) || scheduledAt < Date.now() + SCHEDULE_MIN_LEAD_MS) {
      showToast(tr("請選擇晚於目前時間的發送時間。", "Choose a send time in the future."));
      timeInput?.focus?.();
      return;
    }

    if (createButton) createButton.disabled = true;
    const response = await sendExtensionMessage({
      type: "CQS_SCHEDULE_CREATE",
      text,
      scheduledAt,
      scopeKey: state.scopeKey,
      conversationId: getConversationId(),
      url: location.href,
      timeZone: (() => {
        try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (_) { return ""; }
      })(),
    });
    if (createButton) createButton.disabled = false;

    if (!response?.ok) {
      showToast(scheduleReasonMessage(response?.reason), { duration: 5200 });
      return;
    }

    if (state.scheduleDraftSource) clearComposerIfMatches(state.scheduleDraftSource);
    state.scheduleDraftSource = "";
    if (textarea) textarea.value = "";
    if (timeInput) timeInput.value = formatLocalDateTimeInput(defaultScheduledEpoch());
    showToast(tr("已設定 {time} 單次發送。即使切到其他分頁或最小化視窗，Firefox 仍會由背景排程觸發。", "One-time send scheduled for {time}. Firefox will trigger it in the background even if you switch tabs or minimize the window.", {
      time: formatScheduledDisplay(scheduledAt),
    }), { duration: 6200 });
    await refreshScheduledItems({ render: false });
    closeSchedulePanel();
    state.managerOpen = true;
    state.managerTab="automation";
    markManagerDirty();
    renderUi();
  }

  function clearScheduleLongPressTimer() {
    if (state.scheduleLongPressTimer) clearTimeout(state.scheduleLongPressTimer);
    state.scheduleLongPressTimer = null;
  }

  function onQueueButtonPointerDown(event) {
    if (!event.isTrusted) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    clearScheduleLongPressTimer();
    state.scheduleLongPressTriggered = false;
    state.scheduleLongPressTimer = setTimeout(() => {
      state.scheduleLongPressTimer = null;
      state.scheduleLongPressTriggered = true;
      void (async () => {
        const dictation = await finishDictationBeforeQueue();
        if (!dictation.ok) return;
        await openSchedulePanel();
      })();
    }, SCHEDULE_LONG_PRESS_MS);
  }

  function onQueueButtonPointerEnd() {
    clearScheduleLongPressTimer();
  }

  function onQueueButtonClick(event) {
    if (!event.isTrusted) return;
    if (state.scheduleLongPressTriggered) {
      state.scheduleLongPressTriggered = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!normalizeText(getComposerText()) && !getActiveDictationControl() && !state.dictationFinalizing) {
      openManager(false);
      return;
    }
    void addCurrentComposerToQueue();
  }

  function ensureQueueButton() {
    const anchor = getQueueAnchorButton();
    const send = getSendButton(false);
    let btn = getOwnedUi("cqs-floating-button");
    if (!btn) {
      btn = document.createElement("button");
      btn.id = "cqs-floating-button";
    ownedUi.add(btn);
      btn.type = "button";
      btn.dataset.cqsQueueButton = "1";
      btn.title = tr("短按加入佇列；長按開啟單次定時發送。多則佇列訊息可用單獨一行 --- 分隔。", "Click to add to queue (empty composer: manage); right-click to manage and schedule the queue start; long-press for a one-time scheduled send. Separate queued messages with --- on its own line.");
      btn.innerHTML = `
        <span class="cqs-btn-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M8 6h9"></path>
            <path d="M8 12h9"></path>
            <path d="M8 18h5"></path>
            <path d="M4 6h.01"></path>
            <path d="M4 12h.01"></path>
            <path d="M4 18h.01"></path>
            <path d="M18 17v4"></path>
            <path d="M16 19h4"></path>
          </svg>
        </span>
        <span class="cqs-btn-label">${tr("加入佇列", "Add to queue")}</span>
        <span class="cqs-btn-badge" aria-hidden="true" hidden></span>
      `;
      btn.addEventListener("pointerdown", onQueueButtonPointerDown);
      btn.addEventListener("pointerup", onQueueButtonPointerEnd);
      btn.addEventListener("pointercancel", onQueueButtonPointerEnd);
      btn.addEventListener("pointerleave", onQueueButtonPointerEnd);
      btn.addEventListener("click", onQueueButtonClick);
      btn.addEventListener("contextmenu", (event) => {
        if (!event.isTrusted) return;
        event.preventDefault();
        clearScheduleLongPressTimer();
        state.scheduleLongPressTriggered = false;
        openManager(false);
      });
    }

    if (anchor?.parentElement) {
      const next = anchor.nextSibling;
      if (btn.parentElement !== anchor.parentElement || btn.previousSibling !== anchor) {
        anchor.parentElement.insertBefore(btn, next);
      }
      btn.dataset.cqsPlacement = "left-tools";
    } else if (send?.parentElement) {
      if (btn.parentElement !== send.parentElement || btn.nextSibling !== send) {
        send.parentElement.insertBefore(btn, send);
      }
      btn.dataset.cqsPlacement = "send-fallback";
    } else {
      return;
    }

    updateFloatingButton();
  }

  function updateFloatingButton() {
    const floating = document.getElementById("cqs-floating-button");
    if (!floating) return;
    const queueCount = state.queue.length;
    const scheduledCount = state.scheduleItems.length;
    const count = queueCount + scheduledCount;
    const badge = floating.querySelector(".cqs-btn-badge");
    if (badge) {
      setTextIfChanged(badge, String(count));
      badge.hidden = count === 0;
    }
    floating.classList.toggle("cqs-has-queue", count > 0);
    if (scheduledCount > 0) {
      floating.setAttribute("aria-label", tr(
        "加入佇列，目前一般佇列 {queue} 則、定時 {scheduled} 則",
        "Add to queue, {queue} regular and {scheduled} scheduled",
        { queue: queueCount, scheduled: scheduledCount },
      ));
    } else {
      floating.setAttribute("aria-label", queueCount
        ? tr("加入佇列，目前 {count} 則", "Add to queue, {count} queued", { count: queueCount })
        : tr("加入佇列", "Add to queue"));
    }
  }

  function ensurePreviewBar() {
    let bar = getOwnedUi("cqs-preview-bar");
    if (bar) return bar;

    bar = document.createElement("section");
    bar.id = "cqs-preview-bar";
    ownedUi.add(bar);
    bar.innerHTML = `
      <div class="cqs-preview-main" data-cqs-action="open-manager" title="${tr("點擊管理完整佇列", "Click to manage the full queue")}">
        <span class="cqs-count" data-cqs-count>${tr("佇列 0", "Queue 0")}</span>
        <span class="cqs-preview-text" data-cqs-preview-text>${tr("目前沒有佇列訊息", "The queue is empty")}</span>
      </div>
      <div class="cqs-preview-actions" aria-label="${tr("佇列操作", "Queue actions")}">
        <button type="button" data-cqs-action="continue" hidden>${tr("繼續", "Resume")}</button>
        <button type="button" data-cqs-action="stop" aria-label="${tr("停止佇列發送", "Stop queue sending")}" hidden>${tr("停止", "Stop")}</button>
        <button type="button" data-cqs-action="recover-rollover" hidden>Recover queue</button>
        <button type="button" data-cqs-action="open-manager">${tr("管理", "Manage")}</button>
      </div>
    `;
    bar.addEventListener("click", onCqsClick);
    return bar;
  }

  function placePreviewBar() {
    const root = getComposerRoot();
    const bar = ensurePreviewBar();
    if (!root?.parentElement) return;

    if (bar.parentElement !== root.parentElement || bar.nextSibling !== root) {
      root.parentElement.insertBefore(bar, root);
    }
  }

  function positionManager() {
    const manager = getOwnedUi("cqs-manager");
    if (!manager) return;
    // Fixed viewport drawer, independent of composer height and host layout.
    manager.style.removeProperty("bottom");
  }

  const MANAGER_TABS=["queue","rollover","automation","tools"];
  function normalizeManagerTab(tab) {
    return MANAGER_TABS.includes(tab)?tab:tab==="auto-stop"?"automation":"queue";
  }

  function renderManagerTabs(manager) {
    const active=normalizeManagerTab(state.managerTab);
    for(const panel of manager.querySelectorAll("[data-cqs-tab-panel]")) {
      const hidden=panel.dataset.cqsTabPanel!==active;
      if(panel.hidden!==hidden) panel.hidden=hidden;
    }
    for(const name of MANAGER_TABS) {
      const tab=manager.querySelector("[data-cqs-action='tab-"+name+"']");
      if(tab) {tab.setAttribute("aria-selected",String(active===name));tab.tabIndex=active===name?0:-1;}
    }
  }

  function ensureManager() {
    let manager = getOwnedUi("cqs-manager");
    if (manager) return manager;

    manager = document.createElement("div");
    manager.id = "cqs-manager";
    ownedUi.add(manager);

    manager.hidden=true;
    manager.innerHTML = `
      <div class="cqs-manager-card" role="dialog" aria-modal="false" aria-label="Queue Manager">
        <header class="cqs-manager-head">
          <div class="cqs-manager-title-row"><div class="cqs-manager-title">Queue Manager</div></div>
          <span class="cqs-drawer-version" data-cqs-drawer-version></span>
          <button type="button" class="cqs-manager-close" data-cqs-action="close-manager" aria-label="Close Queue Manager">×</button>
        </header>
        <div class="cqs-drawer-summary">
          <span class="cqs-drawer-state" data-cqs-drawer-state>Idle</span>
          <span class="cqs-manager-badge" data-cqs-manager-count>0/${state.maxQueue}</span>
          <span class="cqs-drawer-auto" data-cqs-drawer-auto>Auto Stop Off</span>
        </div>
        <div class="cqs-manager-tabs" role="tablist" aria-label="Queue manager tabs">
          <button type="button" role="tab" id="cqs-tab-queue" aria-controls="cqs-panel-queue" aria-selected="true" data-cqs-action="tab-queue"><span aria-hidden="true">▤</span> Queue</button>
          <button type="button" role="tab" id="cqs-tab-rollover" aria-controls="cqs-panel-rollover" aria-selected="false" data-cqs-action="tab-rollover"><span aria-hidden="true">↻</span> Rollover</button>
          <button type="button" role="tab" id="cqs-tab-automation" aria-controls="cqs-panel-automation" aria-selected="false" data-cqs-action="tab-automation"><span aria-hidden="true">ϟ</span> Automation</button>
          <button type="button" role="tab" id="cqs-tab-tools" aria-controls="cqs-panel-tools" aria-selected="false" data-cqs-action="tab-tools"><span aria-hidden="true">⚙</span> Tools</button>
        </div>
        <div class="cqs-manager-body" id="cqs-panel-queue" role="tabpanel" aria-labelledby="cqs-tab-queue" data-cqs-tab-panel="queue">
          <section class="cqs-drawer-section">
            <h2>Queue summary</h2>
            <p>Manage regular queued messages. One-time scheduled sends are in Automation.</p>
            <div class="cqs-drawer-metrics">
              <div><span>Items</span><strong data-cqs-metric-items>0</strong></div>
              <div><span>Remaining</span><strong data-cqs-metric-remaining>0</strong></div>
              <div><span>Scheduled</span><strong data-cqs-metric-scheduled>0</strong></div>
              <div><span>Preserved</span><strong data-cqs-metric-preserved>0</strong></div>
            </div>
          </section>
          <div data-cqs-drawer-activity></div>
          <div class="cqs-drawer-section-head"><h2>Queue list</h2><button type="button" class="cqs-drawer-primary" data-cqs-action="add-current">+ Queue current input</button></div>
          <section class="cqs-drawer-section cqs-queue-message-editor" data-cqs-message-editor hidden>
            <h2 data-cqs-message-editor-title>Add queued message</h2>
            <textarea rows="6" data-cqs-message-editor-text aria-label="Queued message text" placeholder="Enter a message to queue"></textarea>
            <p data-cqs-message-editor-status role="status"></p>
            <div class="cqs-queue-start-buttons">
              <button type="button" class="cqs-drawer-primary" data-cqs-action="save-queue-message">Add to queue</button>
              <button type="button" data-cqs-action="cancel-queue-message">Cancel</button>
            </div>
          </section>
          <div class="cqs-manager-list" data-cqs-list></div>
        </div>
        <div class="cqs-manager-body" id="cqs-panel-rollover" role="tabpanel" aria-labelledby="cqs-tab-rollover" data-cqs-tab-panel="rollover" hidden>
          <h2>Conversation rollover</h2><p>Automatically continue in a new chat when the context is full.</p>
        <div class="cqs-queue-start cqs-rollover-settings">
          <label class="cqs-queue-start-label">
            <span>${tr("新聊天室開始訊息", "Start new conversation messages")}</span>
            <textarea rows="9" maxlength="20000" data-cqs-rollover-message placeholder="${tr("留空停用自動轉移", "Leave empty to disable automatic continuation")}"></textarea>
          </label>
          <div class="cqs-queue-start-buttons">
            <button type="button" data-cqs-action="save-rollover-message">${tr("儲存", "Save")}</button>
            <button type="button" data-cqs-action="copy-rollover-message">${tr("複製", "Copy")}</button>
            <button type="button" data-cqs-action="cancel-rollover" hidden>${tr("取消轉移", "Cancel transfer")}</button>
            <button type="button" data-cqs-action="recover-rollover" hidden>Recover queue</button>
            <button type="button" data-cqs-action="return-rollover-source" hidden>Original chat</button>
          </div>
          <div class="cqs-queue-start-status" data-cqs-rollover-status></div>
        </div>

          <div class="cqs-drawer-edit-state" data-cqs-start-edit-state role="status"></div>
          <section class="cqs-drawer-section"><h2>Effective Start message</h2><p>Read-only preview including the Auto Stop instruction when enabled. An in-flight handoff keeps its frozen text.</p>
            <textarea rows="5" readonly data-cqs-effective-start aria-label="Effective Start message"></textarea>
          </section>
          <section class="cqs-drawer-section"><h2>Recovery policy</h2><p>Verified continuation resumes automatically. Unverified or mismatched content stays preserved for review. The Start message is always a one-shot send.</p>
            <div class="cqs-drawer-detail" data-cqs-transfer-state></div>
          </section>
        </div>
        <div class="cqs-manager-body cqs-auto-stop-panel" id="cqs-panel-automation" role="tabpanel" aria-labelledby="cqs-tab-automation" data-cqs-tab-panel="automation" hidden>
          <section class="cqs-drawer-section"><h2>Auto Stop</h2>
          <div class="cqs-auto-stop-toggle">
            <span class="cqs-auto-stop-title">Automatic stop for this conversation</span>
            <button type="button" data-cqs-action="toggle-auto-stop" data-cqs-auto-stop-enabled aria-pressed="false">Enable Auto Stop</button>
          </div>
          <div class="cqs-queue-start-status" data-cqs-auto-stop-status role="status"></div>
          <label class="cqs-queue-start-label">
            <span>Instruction automatically appended to Start new conversation messages</span>
            <textarea rows="5" readonly data-cqs-auto-stop-instruction></textarea>
          </label>
          <div class="cqs-queue-start-buttons">
            <button type="button" data-cqs-action="copy-auto-stop-instruction">Copy instruction</button>
          </div>
          <div class="cqs-queue-start-status">For a manually started chat, include the instruction in your initial prompt. Only the exact final marker in a completed AI response stops the regular queue. Remaining messages and repeats are preserved. Resume manually to continue.</div>

          </section>
          <section class="cqs-drawer-section">
            <h2>Model selection</h2>
            <p data-cqs-model-policy-status role="status"></p>
            <button type="button" data-cqs-action="toggle-model-policy">Use current model</button>
            <p>High is the default. Current model mode uses your native ChatGPT selection, including in automatic continuation chats.</p>
          </section>
          <h2>Scheduling</h2>
        <div class="cqs-queue-start">
          <label class="cqs-queue-start-label">
            <span>${tr("佇列開始時間", "Queue start time")}</span>
            <input type="datetime-local" step="60" data-cqs-queue-start-input>
          </label>
          <div class="cqs-queue-start-buttons">
            <button type="button" data-cqs-action="set-queue-start">${tr("設定開始時間", "Schedule start")}</button>
            <button type="button" data-cqs-action="start-queue-now" hidden>${tr("立即開始", "Start now")}</button>
            <button type="button" data-cqs-action="cancel-queue-start" hidden>${tr("取消並暫停", "Cancel & pause")}</button>
          </div>
          <div class="cqs-queue-start-status" data-cqs-queue-start-status role="status"></div>
        </div>

          <div class="cqs-drawer-section-head"><h2>One-time scheduled sends</h2><button type="button" data-cqs-action="add-schedule">+ Add schedule</button></div>
          <div data-cqs-schedule-editor></div>
          <div class="cqs-manager-list" data-cqs-scheduled-list></div>
        </div>
        <div class="cqs-manager-body" id="cqs-panel-tools" role="tabpanel" aria-labelledby="cqs-tab-tools" data-cqs-tab-panel="tools" hidden>
          <section class="cqs-drawer-section"><h2>Export &amp; transfer</h2><p>Download conversations, create handoffs and manage reusable prompts.</p><div data-cqs-tools-host></div></section>
          <section class="cqs-drawer-section"><h2>Diagnostics</h2><p>Export local queue diagnostics for troubleshooting.</p><button type="button" data-cqs-action="export-diagnostic">Export diagnostics</button></section>
        </div>
        <footer class="cqs-drawer-footer">
          <div class="cqs-drawer-status" data-cqs-drawer-status role="status"></div>
          <div class="cqs-manager-actions">
            <button type="button" class="cqs-drawer-primary" data-cqs-action="continue" hidden>Resume</button>
            <button type="button" data-cqs-action="stop" hidden>Stop future sends</button>
            <button type="button" data-cqs-action="open-rollover-review" hidden>Review recovery</button>
            <details class="cqs-drawer-more"><summary>More</summary><div><button type="button" data-cqs-action="clear">Clear regular queue</button></div></details>
          </div>
        </footer>
      </div>
    `;
    const managerIconUrl = getExtensionUrl("icons/icon-32.png");
    const managerTitleRow = manager.querySelector(".cqs-manager-title-row");
    if (managerIconUrl && managerTitleRow) {
      const managerIcon = document.createElement("img");
      managerIcon.className = "cqs-manager-icon";
      managerIcon.src = managerIconUrl;
      managerIcon.alt = "";
      managerTitleRow.prepend(managerIcon);
    }

    manager.addEventListener("click", onCqsClick);
    manager.addEventListener("input", onManagerInput);
    manager.addEventListener("change", event => {
      if (!event.isTrusted) return;
      const input=event.target.closest("[data-cqs-repeat-input]");
      if (input) void changeItemRepeat(getItemIdFromAction(input),Number(input.value),false);
    });
    manager.addEventListener("keydown", event => {
      if (!event.isTrusted) return;
      const tab=event.target.closest("[role='tab']");
      if(tab && ["ArrowLeft","ArrowRight","Home","End"].includes(event.key)) {
        event.preventDefault();const current=MANAGER_TABS.indexOf(normalizeManagerTab(state.managerTab));
        const next=event.key==="Home"?0:event.key==="End"?MANAGER_TABS.length-1:(current+(event.key==="ArrowRight"?1:-1)+MANAGER_TABS.length)%MANAGER_TABS.length;
        state.managerTab=MANAGER_TABS[next];renderUi();manager.querySelector("[data-cqs-action='tab-"+state.managerTab+"']")?.focus();return;
      }
      if(event.key==="Escape"&&!document.getElementById("cqs-export-modal")?.matches(":not([hidden])")) {event.preventDefault();closeManager();return;}
      if (event.key!=="Enter") return;
      const input=event.target.closest("[data-cqs-repeat-input]");
      if (input) {event.preventDefault();input.blur();}
    });
    manager.querySelector("[data-cqs-queue-start-input]").addEventListener("input", event => {
      if (event.isTrusted) event.target.dataset.cqsEdited = "1";
    });
    document.documentElement.appendChild(manager);
    window.__CQS_CONVERSATION_EXPORT__?.mountTools?.(manager.querySelector("[data-cqs-tools-host]"));
    return manager;
  }

  function renderManagerList() {
    const manager = ensureManager();
    const list = manager.querySelector("[data-cqs-list]");
    const scheduledList=manager.querySelector("[data-cqs-scheduled-list]");
    if (!list || !scheduledList) return;

    list.textContent = "";scheduledList.textContent="";
    if(!state.scheduleItems.length) {const note=document.createElement("div");note.className="cqs-empty-note";note.textContent="No one-time scheduled sends.";scheduledList.appendChild(note);}

    const recovery=!state.queue.length&&state.reloadRecoveryCandidate?.scope===state.scopeKey?state.reloadRecoveryCandidate:null;
    if(recovery?.rows?.length) {
      const note=document.createElement("div");
      note.className="cqs-empty-note";
      note.textContent="Preserved queue (read-only). Recover queue to resume, or copy the original contents.";
      list.appendChild(note);
      for(const [index,row] of recovery.rows.entries()) {
        const card=document.createElement("article");
        card.className="cqs-item-card";
        const label=document.createElement("div");
        label.textContent=(index+1)+". "+(row.kind==="rollover"?"Start message (already attempted)":"Queued message")+" — "+(row.repeatRemaining==="unlimited"?"Unlimited":row.repeatRemaining+" remaining");
        const textarea=document.createElement("textarea");
        textarea.className="cqs-item-textarea";
        textarea.readOnly=true;textarea.value=row.text;
        textarea.setAttribute("aria-label","Preserved message "+(index+1));
        const body=document.createElement("div");body.className="cqs-item-body";label.className="cqs-item-heading";body.append(label,textarea);
        const indexEl=document.createElement("div");indexEl.className="cqs-item-index";indexEl.textContent=String(index+1);
        card.dataset.cqsItemStatus="preserved";card.append(indexEl,body);list.appendChild(card);
      }
    }

    if (!state.queue.length) {
      if(!recovery?.rows?.length) {
      const empty = document.createElement("div");
      empty.className = "cqs-empty-note";
      empty.textContent = "No regular queued messages. Add the current chat input to begin.";
      list.appendChild(empty);
      }
    }

    const makeActionButton = (label, action, disabled = false) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.cqsAction = action;
      button.textContent = label;
      button.disabled = disabled;
      return button;
    };

    state.queue.forEach((item, index) => {
      const card = document.createElement("article");
      card.className = "cqs-item-card";
      if (item.kind === "handoff" || item.kind==="rollover") card.classList.add("cqs-item-handoff");
      card.dataset.cqsItemStatus=String(item.status||"pending");
      card.dataset.cqsItemId = item.id;

      const indexEl = document.createElement("div");
      indexEl.className = "cqs-item-index";
      indexEl.textContent = String(index + 1);

      const body = document.createElement("div");
      body.className = "cqs-item-body";

      const textarea = document.createElement("textarea");
      textarea.className = "cqs-item-textarea";
      textarea.dataset.cqsItemText = "1";
      textarea.value = item.text;
      textarea.placeholder = tr("輸入這一則要發送的訊息", "Enter the message to send");
      textarea.setAttribute("aria-label", tr("第 {index} 則訊息", "Message {index}", { index: index + 1 }));
      textarea.readOnly = true;

      const actions = document.createElement("div");
      actions.className = "cqs-item-actions";
      actions.appendChild(makeActionButton(tr("上移", "Move up"), "move-up", !canMoveQueueMessage(item.id,-1)));
      actions.appendChild(makeActionButton(tr("下移", "Move down"), "move-down", !canMoveQueueMessage(item.id,1)));
      actions.appendChild(makeActionButton("Edit", "edit-item", !canEditQueueMessage(item)));
      actions.appendChild(makeActionButton(tr("複製", "Copy"), "copy-item"));
      actions.appendChild(makeActionButton(tr("刪除", "Delete"), "delete-item", Boolean(item.bootstrapPhase || item.responseRetry || item.streamRecovery) || state.running && index === 0));

      const repeat=document.createElement("div");
      repeat.className="cqs-item-repeat";
      const label=document.createElement("span");
      label.textContent=tr("剩餘次數","Repeat remaining");
      const minus=makeActionButton("−","repeat-minus");
      minus.setAttribute("aria-label",tr("減少次數","Decrease repeat count"));
      const number=document.createElement("input");
      number.type="number";number.min="1";number.max="1000";number.step="1";
      number.dataset.cqsRepeatInput="1";
      number.setAttribute("aria-label",tr("剩餘發送次數","Remaining sends"));
      const remaining=item.kind==="rollover"?1:normalizeRepeatRemaining(item.repeatRemaining);
      number.value=remaining==="unlimited"?"":String(remaining);
      number.placeholder=remaining==="unlimited"?"∞":"";
      const unlimited=makeActionButton("∞","repeat-unlimited");
      unlimited.setAttribute("aria-label",tr("無限重複","Unlimited repeat"));
      unlimited.title=tr("切換無限重複；再次按下恢復為 1 次","Toggle Unlimited repeat; click again to return to 1 remaining send");
      unlimited.setAttribute("aria-pressed",String(remaining==="unlimited"));
      const plus=makeActionButton("+","repeat-plus");
      plus.setAttribute("aria-label",tr("增加次數","Increase repeat count"));
      repeat.append(label,minus,number,plus,unlimited);
      const heading=document.createElement("div");heading.className="cqs-item-heading";
      heading.textContent=queueItemHeading(item);
      body.appendChild(heading);
      body.appendChild(textarea);
      body.appendChild(repeat);
      body.appendChild(actions);
      card.appendChild(indexEl);
      card.appendChild(body);
      list.appendChild(card);
    });

    state.scheduleItems.forEach((item) => {
      const card = document.createElement("article");
      card.className = "cqs-item-card cqs-item-scheduled";
      card.dataset.cqsScheduleId = String(item.id || "");

      const indexEl = document.createElement("div");
      indexEl.className = "cqs-item-index cqs-item-schedule-index";
      indexEl.textContent = "◷";
      indexEl.setAttribute("aria-hidden", "true");

      const body = document.createElement("div");
      body.className = "cqs-item-body";

      const meta = document.createElement("div");
      meta.className = "cqs-item-schedule-meta";
      const badge = document.createElement("span");
      badge.className = "cqs-item-schedule-badge";
      badge.textContent = item.status === "firing" ? tr("發送中", "Sending") : tr("定時", "Scheduled");
      const time = document.createElement("strong");
      time.textContent = formatScheduledDisplay(Number(item.scheduledAt));
      meta.append(badge, time);

      const textarea = document.createElement("textarea");
      textarea.className = "cqs-item-textarea cqs-item-scheduled-text";
      textarea.dataset.cqsScheduledText = "1";
      textarea.value = String(item.text || "");
      textarea.readOnly = true;
      textarea.setAttribute("aria-label", tr("定時訊息，預定 {time}", "Scheduled message for {time}", {
        time: formatScheduledDisplay(Number(item.scheduledAt)),
      }));

      const actions = document.createElement("div");
      actions.className = "cqs-item-actions";
      actions.appendChild(makeActionButton(tr("複製", "Copy"), "copy-scheduled-item"));
      actions.appendChild(makeActionButton(
        item.status === "firing" ? tr("發送中", "Sending") : tr("取消定時", "Cancel schedule"),
        "cancel-scheduled-item",
        item.status === "firing",
      ));

      body.append(meta, textarea, actions);
      card.append(indexEl, body);
      scheduledList.appendChild(card);
    });
  }

  function openManager(focusFirst = false) {
    state.managerOpen = true;
    if(focusFirst) state.managerTab="queue";
    markManagerDirty();
    renderUi();
    void refreshScheduledItems();
    if (focusFirst) {
      setTimeout(() => {
        const first = document.querySelector("#cqs-manager [data-cqs-item-text]");
        first?.focus();
        first?.setSelectionRange(0, 0);
      }, 50);
    }
  }

  function closeManager() {
    closeSchedulePanel();
    state.managerOpen = false;
    renderUi();
  }

  function getQueueStatusText(status) {
    if (status === "waiting") return tr("等待可送出", "Waiting to send");
    if (status === "awaiting-response" || status === "generating") return tr("等待回覆完成", "Waiting for response");
    if (status === "sending") return tr("正在送出", "Sending");
    if (status === "prepared") return "Prepared — waiting for Send";
    if (status === "uncertain") return tr("送出狀態未確認", "Submission uncertain");
    return tr("正在處理", "Processing");
  }

  function queueStartPending(value = state, now = Date.now()) {
    return Number.isSafeInteger(value.queueStartAt) && value.queueStartAt > now;
  }

  function queueStartEditable() {
    return queueScopeReadyForInput() && !state.running && !state.runPromise
      && !state.scheduledSendActive && !state.queueStartEditing
      && !state.queue.some(item => ["sending", "uncertain", "awaiting-response"].includes(item.status));
  }

  function renderQueueStart(manager) {
    const input = manager.querySelector("[data-cqs-queue-start-input]");
    if (!input) return;
    const scheduled = state.queueStartAt > 0;
    const editable = queueStartEditable();
    const stamp = state.scopeKey + ":" + state.queueStartAt;
    if (input.dataset.cqsStamp !== stamp) {
      input.dataset.cqsStamp = stamp;
      delete input.dataset.cqsEdited;
      input.value = formatLocalDateTimeInput(state.queueStartAt || defaultScheduledEpoch());
    } else if (!input.dataset.cqsEdited && !scheduled && !input.matches(":focus")) {
      input.value = formatLocalDateTimeInput(defaultScheduledEpoch());
    }
    input.disabled = !editable;
    manager.querySelector("[data-cqs-action='set-queue-start']").disabled = !editable;
    for (const action of ["start-queue-now", "cancel-queue-start"]) {
      const button = manager.querySelector("[data-cqs-action='" + action + "']");
      button.hidden = !scheduled;
      button.disabled = !editable;
    }
    const message = scheduled
      ? tr("開始時間：{time}。僅延後第一則；後續依序送出。", "Starts at {time}. Only the first message is delayed; the rest follow in order.", { time: formatScheduledDisplay(state.queueStartAt) })
      : tr("未設定：依照一般佇列自動送出。", "Not scheduled: regular automatic sending.");
    setTextIfChanged(manager.querySelector("[data-cqs-queue-start-status]"), message + " · " + getScheduleTimeZoneLabel());
  }

  // Use the existing conversation lease when changing a start time. Reload
  // persisted queue state under the lease, so editing cannot race a send
  // already owned by another tab. The start time is part of the same scope.
  async function changeQueueStart(action, input) {
    if (!queueStartEditable()) {
      showToast(tr("佇列正在執行或有未確認的訊息。", "Queue is running or has an unconfirmed submission. Stop or resolve it before scheduling."));
      return;
    }
    let at = 0;
    if (action === "set-queue-start") {
      at = new Date(input.value).getTime();
      const now = Date.now();
      if (!Number.isSafeInteger(at) || at < now + SCHEDULE_MIN_LEAD_MS || at > now + 366 * 86400000) {
        showToast(tr("請選擇未來一年內的有效時間。", "Choose a valid future time within one year."));
        return;
      }
    }
    const scope = state.scopeKey;
    state.queueStartEditing = true;
    state.autoRunArmed = false;
    renderUi();
    let acquired = false;
    try {
      await state.pendingPersist;
      if (state.storageFault || getScopeKeyForLocation() !== scope || state.scopeKey !== scope) return;
      const lease = await acquireQueueLease(scope);
      if (!lease.ok) {
        showToast(leaseFailureMessage(lease),{duration:8000});
        return;
      }
      acquired = true;
      const saved = await storageGet(scope);
      if (!saved || state.storageFault || state.scopeKey !== scope || getScopeKeyForLocation() !== scope) return;
      applySavedQueueState(saved);
      if (state.queue.some(item => ["sending", "uncertain", "awaiting-response"].includes(item.status))) {
        showToast(tr("有未確認或正在等待回覆的訊息。", "Resolve the existing submission before scheduling."));
        return;
      }
      state.queueStartAt = at;
      if (action === "cancel-queue-start") {
        // Cancel never means send now.
        if (state.queue.length && !state.pausedReason) state.pausedReason = "stopped";
      } else if (state.pausedReason === "stopped") {
        state.pausedReason = "";
      }
      // A prior error remains paused until the user explicitly retries.
      if (!(await storageSet(state, scope))) return;
      delete input.dataset.cqsEdited;
      showToast(action === "set-queue-start"
        ? tr("已設定佇列開始時間。", "Queue start time saved.")
        : action === "cancel-queue-start"
          ? tr("已取消開始時間並暫停佇列。", "Start time canceled; queue paused.")
          : tr("已取消等待，佇列將依序送出。", "Start delay removed. Queue will continue in order."));
    } finally {
      if (acquired) await releaseQueueLease(scope);
      state.queueStartEditing = false;
      markManagerDirty();
      renderUi();
      if (state.scopeKey === getScopeKeyForLocation()) requestAutoRun();
    }
  }

  function getQueueResumeState(value) {
    const pause=effectiveQueuePause(value);
    const stalled=Boolean(value.running && !value.userStopped && !value.abort
      && (value.leaseInterrupted || runningLeaseExpired(value)
        || (value.queueWaitPhase==="after-send" && value.queueWaitSince>0
          && Date.now()-value.queueWaitSince>=60000
          && ["completion-control-missing","assistant-response-missing","assistant-progress-not-observed","conversation-turns-not-detected","conversation-view-not-current","idle-control-missing"].includes(value.queueWaitReason))));
    const visible = Boolean(value.queue.length && ((!value.running && (pause || value.leaseFailure)) || stalled));
    return { visible, retry: stalled || pause==="error" || (!pause && Boolean(value.leaseFailure)), stalled,
      enabled: visible && !value.storageFault && (stalled || !value.runPromise) && !value.scopeSwitching
        && !value.queueStartEditing && !value.rolloverRecovering && !value.rolloverId
        && !value.scheduledSendActive && !value.rolloverJournal?.id };
  }

  // A local Stop can outlive a durable snapshot written before the stop.
  // Never hide the only recovery action because that snapshot is older.
  function effectiveQueuePause(value) {
    return value.pausedReason || (value.userStopped && value.queue.length ? "stopped" : "");
  }

  function runningLeaseExpired(value,now=Date.now()) {
    return Boolean(value.running && value.activeRunScope && value.leaseScope===value.activeRunScope
      && value.leaseToken && !value.leaseTransferInFlight && !value.scopeSwitching
      && Number(value.leaseExpiresAt)>0 && value.leaseExpiresAt<=now);
  }

  function canEditRepeat(item) {
    return Boolean(item && item.kind!=="rollover" && !item.responseRetry && !item.streamRecovery && state.initialized && !state.storageFault
      && !state.scopeSwitching && !state.queueStartEditing && !state.rolloverId && !state.rolloverRecovering
      && !state.scheduledSendActive && state.scopeKey===getScopeKeyForLocation()
      && (state.running ? !state.abort && !state.leaseInterrupted && state.leaseScope===state.scopeKey
        && Boolean(state.leaseToken) && state.leaseExpiresAt>Date.now() : !state.runPromise));
  }

  function queueItemHeading(item) {
    return (item.streamRecovery?"Stream recovery · One-shot":item.bootstrapPhase==="ack"?"Start message · Record only":item.bootstrapPhase==="execute"?"Start execution · One-shot":item.kind==="rollover"?"Start message · One-shot":item.kind==="handoff"?"Handoff summary":item.kind==="saved-prompt"?"Saved prompt":"Queued message")+" · "+String(item.status||"pending").replace(/-/g," ");
  }

  function renderRepeatControls(manager) {
    for (const card of manager.querySelectorAll("[data-cqs-item-id]")) {
      const item=state.queue.find(x=>x.id===card.dataset.cqsItemId);
      const input=card.querySelector("[data-cqs-repeat-input]");
      if (!item || !input) continue;
      const status=String(item.status||"pending");if(card.dataset.cqsItemStatus!==status) card.dataset.cqsItemStatus=status;
      setTextIfChanged(card.querySelector(".cqs-item-heading"),queueItemHeading(item));
      const editor=card.querySelector("[data-cqs-item-text]");
      if(editor && editor.value!==item.text) editor.value=item.text;
      const edit=card.querySelector("[data-cqs-action='edit-item']");
      if(edit) edit.disabled=!canEditQueueMessage(item);
      for(const [action,delta] of [["move-up",-1],["move-down",1]]) {
        const button=card.querySelector("[data-cqs-action='"+action+"']");
        if(button) button.disabled=!canMoveQueueMessage(item.id,delta);
      }
      const value=item.kind==="rollover"?1:normalizeRepeatRemaining(item.repeatRemaining);
      const enabled=canEditRepeat(item);
      const infinite=value==="unlimited";
      if (!input.matches(":focus") || infinite) input.value=infinite?"":String(value);
      input.placeholder=infinite?"∞":"";
      input.disabled=!enabled||infinite;
      card.querySelector("[data-cqs-action='repeat-minus']").disabled=!enabled||infinite||value<=1;
      card.querySelector("[data-cqs-action='repeat-plus']").disabled=!enabled||infinite||value>=1000;
      const toggle=card.querySelector("[data-cqs-action='repeat-unlimited']");
      if (toggle) {
        toggle.disabled=!enabled;
        toggle.textContent=infinite?"Unlimited":"∞";
        toggle.setAttribute("aria-pressed",String(infinite));
      }
    }
  }

  async function changeItemRepeat(id,value,isDelta) {
    let item=state.queue.find(x=>x.id===id);
    if (!canEditRepeat(item)) {renderUi();return;}
    const toggleUnlimited=!isDelta && value==="toggle-unlimited";
    if (!toggleUnlimited && (!Number.isSafeInteger(value) || (!isDelta && (value<1||value>1000)))) {
      markManagerDirty();renderUi();
      showToast(tr("請輸入 1 至 1000 次","Enter a repeat count from 1 to 1000."));
      return;
    }
    const apply=target=>{
      const current=normalizeRepeatRemaining(target.repeatRemaining);
      if (toggleUnlimited) target.repeatRemaining=current==="unlimited"?1:"unlimited";
      else if (!isDelta || current!=="unlimited") target.repeatRemaining=normalizeRepeatRemaining(isDelta?current+value:value);
      syncRunTotal();
    };
    const scope=state.scopeKey;
    if (state.running) {
      apply(item);
      renderUi();
      if (!(await storageSet(state,scope))) showToast("Repeat change could not be saved. Check the queue before retrying.");
      return;
    }
    // An idle edit must not overwrite a queue owned by another tab.
    state.queueStartEditing=true;
    state.autoRunArmed=false;
    let acquired=false;
    try {
      await state.pendingPersist;
      if (state.storageFault || getScopeKeyForLocation()!==scope) return;
      const lease=await acquireQueueLease(scope);
      if (!lease.ok) {showToast(leaseFailureMessage(lease),{duration:8000});return;}
      acquired=true;
      const saved=await storageGet(scope);
      if (!saved || state.storageFault || getScopeKeyForLocation()!==scope) return;
      applySavedQueueState(saved);
      item=state.queue.find(x=>x.id===id);
      if (!item || item.kind==="rollover" || state.rolloverId) return;
      apply(item);
      const result=await sendLeaseMessage({type:"CQS_QUEUE_LEASE_SAVE",scopeKey:scope,token:state.leaseToken,snapshot:serializeQueueState(state,scope)});
      if (!result.ok) {
        const latest=await storageGet(scope);
        if (latest && getScopeKeyForLocation()===scope) applySavedQueueState(latest);
        showToast("Repeat change not saved; queue lock unavailable.");
      }
    } finally {
      if (acquired) await releaseQueueLease(scope);
      state.queueStartEditing=false;
      markManagerDirty();
      renderUi();
      requestAutoRun();
    }
  }

  function renderUi() {
    const bar = ensurePreviewBar();
    const manager = ensureManager();
    if (state.schedulePanelOpen) positionSchedulePanel();

    const count = bar.querySelector("[data-cqs-count]");
    const preview = bar.querySelector("[data-cqs-preview-text]");
    const stopBtns = document.querySelectorAll("[data-cqs-action='stop']");
    const clearBtn = manager.querySelector("[data-cqs-action='clear']");
    const addCurrentBtn = manager.querySelector("[data-cqs-action='add-current']");
    const continueBtns = [bar, manager].map(root => root.querySelector("[data-cqs-action='continue']")).filter(Boolean);
    const managerCount = manager.querySelector("[data-cqs-manager-count]");

    const hasQueue = state.queue.length > 0;
    const hasScheduled = state.scheduleItems.length > 0;
    const transferPending=Boolean(state.rolloverJournal?.id || state.rolloverId);
    const recoveryAvailable=Boolean(state.reloadRecoveryCandidate?.scope===state.scopeKey && !hasQueue);
    const transferred=Boolean(state.rolloverTransfer?.id && !hasUntransferredRolloverWork(state));
    const hasPending = hasQueue || hasScheduled || state.queueStartAt > 0 || transferPending || recoveryAvailable || state.pausedReason==="condition-met" || transferred;
    bar.classList.toggle("cqs-empty", !hasPending);
    bar.classList.toggle("cqs-running", state.running);
    bar.hidden = !hasPending;

    const runTotal = getRunTotal();
    const remainingSends=queueRemainingSends(state.queue);
    const runCurrent = getRunCurrentIndex();
    setTextIfChanged(count, state.running
      ? `${runCurrent}/${formatSendCount(runTotal)}`
      : hasQueue && hasScheduled
        ? tr("佇列 {queue} · 定時 {scheduled}", "Queue {queue} · Scheduled {scheduled}", { queue: state.queue.length, scheduled: state.scheduleItems.length })
        : hasScheduled
          ? tr("定時 {count}", "Scheduled {count}", { count: state.scheduleItems.length })
          : tr("佇列 {count}", "Queue {count}", { count: state.queue.length }));
    if(recoveryAvailable) setTextIfChanged(count,"Preserved "+state.reloadRecoveryCandidate.count);
    else if (!state.running && remainingSends>state.queue.length) setTextIfChanged(count,count.textContent+" · "+formatSendCount(remainingSends)+" sends");

    if (state.running) {
      const statusText = getQueueStatusText(state.queue[0]?.status) + (state.queueWaitReason ? " [" + state.queueWaitReason + "]" : "");
      setTextIfChanged(preview, `${statusText} ${runCurrent}/${formatSendCount(runTotal)}：${shorten(state.queue[0]?.text || "")}`);
    } else if (recoveryAvailable && !transferPending) {
      setTextIfChanged(preview,"Preserved continuation queue — Recover queue after checking the first message");
    } else if (state.pausedReason==="condition-met") {
      setTextIfChanged(preview, "Auto Stop: task complete [CHATQUEUE:DONE] — remaining queue preserved");
    } else if (transferred && !transferPending && !state.storageFault) {
      setTextIfChanged(preview,"Continuation transferred — "+state.rolloverTransfer.movedCount+" queued items moved; "+state.rolloverTransfer.retainedCount+" unconfirmed attempts retained here. Check the continuation chat/tab.");
    } else if (hasQueue) {
      if (state.storageFault) {
        setTextIfChanged(preview, "Extension storage failed — copy unsaved messages before reload");
      } else if (state.rolloverId) {
        setTextIfChanged(preview, "Conversation limit: waiting for verified new project chat" + (state.rolloverWatchdog?" · auto recovery active":"") + (state.rolloverBlock ? " [" + state.rolloverBlock + "]" : ""));
      } else if (state.lastFailureCode==="conversation-length-limit" && findConversationLimitNotice()) {
        setTextIfChanged(preview, "Conversation limit — "+(state.rolloverWatchdog?"Auto recovery active (Retry now available)":"Retry continuation") + (state.rolloverBlock?" ["+state.rolloverBlock+"]":""));
      } else if (state.queue.some(item => item.status === "uncertain")) {
        setTextIfChanged(preview, "Submission uncertain — verify the conversation before retrying");
      } else if (acceptedResponseRetryCandidate(state,state.scopeKey,location.pathname)) {
        setTextIfChanged(preview,"Accepted response — automatic completion recovery ["+state.lastFailureCode+"]");
      } else if (state.pausedReason === "error" && bootstrapRetryCandidate(state,state.scopeKey,location.pathname)) {
        setTextIfChanged(preview,"Start execution — automatic retry ["+state.lastFailureCode+"]");
      } else if (state.pausedReason === "error") {
        setTextIfChanged(preview, tr("發送暫停，請重試：{preview}", "Sending paused. Retry: {preview}", { preview: shorten(state.queue[0]?.text || "") }) + (state.lastFailureCode ? " [" + state.lastFailureCode + "]" : ""));
      } else if (effectiveQueuePause(state) === "stopped") {
        setTextIfChanged(preview, tr("已停止後續發送：{preview}", "Future sending stopped: {preview}", { preview: shorten(state.queue[0]?.text || "") }));
      } else if (state.leaseFailure) {
        setTextIfChanged(preview, "Waiting for queue lock [" + state.leaseFailure + "]");
      } else if (state.queueStartAt > 0) {
        setTextIfChanged(preview, tr("預定 {time} 開始：{preview}", "Queue starts at {time}: {preview}", { time: formatScheduledDisplay(state.queueStartAt), preview: shorten(state.queue[0]?.text || "") }));
      } else {
        setTextIfChanged(preview, state.autoRunArmed
          ? tr("等待自動接續：{preview}", "Waiting to continue automatically: {preview}", { preview: shorten(state.queue[0]?.text || "") })
          : tr("已加入，會自動接續：{preview}", "Queued and will continue automatically: {preview}", { preview: shorten(state.queue[0]?.text || "") }));
      }
    } else if (transferPending) {
      setTextIfChanged(preview,"Original queue preserved — "+(state.rolloverWatchdog?"auto recovery active":"recover pending handoff") + (state.rolloverBlock?" ["+state.rolloverBlock+"]":""));
    } else if (state.queueStartAt > 0) {
      setTextIfChanged(preview, tr("預定 {time} 開始，等待加入訊息", "Queue starts at {time}; add messages", { time: formatScheduledDisplay(state.queueStartAt) }));
    } else if (hasScheduled) {
      const nextScheduled = state.scheduleItems[0];
      setTextIfChanged(preview, tr(
        "下一則定時 {time}：{preview}",
        "Next scheduled {time}: {preview}",
        {
          time: formatScheduledDisplay(Number(nextScheduled?.scheduledAt || 0)),
          preview: shorten(nextScheduled?.text || ""),
        },
      ));
    } else {
      setTextIfChanged(preview, state.lastFailureCode==="conversation-length-limit"?"Context limit — no queued messages in this conversation. Check the continuation chat/tab.":state.lastError || tr("目前沒有佇列訊息", "The queue is empty"));
    }

    stopBtns.forEach((btn) => {
      btn.disabled = !state.running;
      btn.hidden = !state.running;
    });

    if (clearBtn) {
      clearBtn.disabled = !hasQueue && !state.queueStartAt;
      setTextIfChanged(clearBtn, hasScheduled ? tr("清空一般佇列", "Clear regular queue") : tr("清空", "Clear"));
    }
    if (addCurrentBtn) addCurrentBtn.disabled = recoveryAvailable || !queueScopeReadyForInput() || state.queue.length >= state.maxQueue || Boolean(state.queueMessageEditor?.busy);
    const resume = getQueueResumeState(state);
    for (const btn of continueBtns) {
      btn.hidden = !resume.visible;
      btn.disabled = !resume.enabled;
      setTextIfChanged(btn, resume.retry ? tr("重試", "Retry") : tr("繼續", "Resume"));
    }
    if (managerCount) {
      setTextIfChanged(managerCount, state.running
        ? tr(
          "{current}/{total} · 佇列 {count}/{max} · 定時 {scheduled}",
          "{current}/{total} · Queue {count}/{max} · Scheduled {scheduled}",
          { current: getRunCurrentIndex(), total: formatSendCount(getRunTotal()), count: state.queue.length, max: state.maxQueue, scheduled: state.scheduleItems.length },
        )
        : state.scheduleItems.length
          ? tr("佇列 {count}/{max} · 定時 {scheduled}", "Queue {count}/{max} · Scheduled {scheduled}", { count: state.queue.length, max: state.maxQueue, scheduled: state.scheduleItems.length })
          : `${state.queue.length}/${state.maxQueue}`);
      if(recoveryAvailable) setTextIfChanged(managerCount,"Preserved "+state.reloadRecoveryCandidate.count+"/"+state.maxQueue);
      else if (remainingSends>state.queue.length) setTextIfChanged(managerCount,managerCount.textContent+" · "+formatSendCount(remainingSends)+" sends remaining");
    }

    for (const root of [bar,manager]) {
      for (const btn of root.querySelectorAll("[data-cqs-action='recover-rollover'],[data-cqs-action='return-rollover-source']")) {
        btn.hidden=!state.rolloverJournal?.id && !(recoveryAvailable && btn.dataset.cqsAction==="recover-rollover");
        btn.disabled=state.running||Boolean(state.runPromise)||state.scopeSwitching||state.queueStartEditing||state.rolloverRecovering||state.scheduledSendActive||state.storageFault;
      }
    }
    renderQueueStart(manager);
    renderRolloverSettings(manager);
    renderAutoStopSettings(manager);
    const modelPolicy=manager.querySelector("[data-cqs-action='toggle-model-policy']");
    if(modelPolicy) {
      modelPolicy.disabled=!canChangeModelPolicy();
      setTextIfChanged(modelPolicy,state.useCurrentModel?"Require High":"Use current model");
      setTextIfChanged(manager.querySelector("[data-cqs-model-policy-status]"),state.useCurrentModel?"Use current model — no automatic model switching for this queue.":"Require High — automatic selection and verification before sending.");
    }
    const status=state.storageFault?"Storage error":state.scopeSwitching?"Switching":transferPending?"Transferring":recoveryAvailable?"Recovery needed":state.pausedReason==="condition-met"?"Task complete":transferred?"Transferred":!hasQueue&&state.lastFailureCode==="conversation-length-limit"?"Context limit · Empty":state.pausedReason==="error"?"Paused · Retry":state.pausedReason==="stopped"?"Stopped":state.running?"Running":state.queueStartAt?"Scheduled":hasQueue?"Ready":"Idle";
    const drawerState=manager.querySelector("[data-cqs-drawer-state]");
    setTextIfChanged(drawerState,status);drawerState.dataset.running=String(state.running&&!state.pausedReason&&!state.storageFault);
    setTextIfChanged(manager.querySelector("[data-cqs-drawer-auto]"),"Auto Stop "+((recoveryAvailable?state.reloadRecoveryCandidate.autoStopEnabled:state.autoStopEnabled)?"On":"Off"));
    setTextIfChanged(manager.querySelector("[data-cqs-drawer-version]"),"v"+String((firefoxApi||chromeApi)?.runtime?.getManifest?.()?.version||""));
    setTextIfChanged(manager.querySelector("[data-cqs-metric-items]"),String(state.queue.length));
    setTextIfChanged(manager.querySelector("[data-cqs-metric-remaining]"),formatSendCount(remainingSends));
    setTextIfChanged(manager.querySelector("[data-cqs-metric-scheduled]"),String(state.scheduleItems.length));
    setTextIfChanged(manager.querySelector("[data-cqs-metric-preserved]"),String(recoveryAvailable?state.reloadRecoveryCandidate.count:0));
    setTextIfChanged(manager.querySelector("[data-cqs-drawer-status]"),preview.textContent);
    setTextIfChanged(manager.querySelector("[data-cqs-transfer-state]"),recoveryAvailable?"Preserved queue: "+state.reloadRecoveryCandidate.count+" items · "+state.reloadRecoveryStage:transferPending?"Transfer pending · "+(state.rolloverBlock||"verifying"):state.rolloverDraft?.id?"Handoff staged · "+state.draftMigrationStage:transferred?"Transfer committed · "+state.rolloverTransfer.movedCount+" queued items moved":"No pending transfer");
    const effective=manager.querySelector("[data-cqs-effective-start]");
    const effectiveText=state.rolloverDraft?.binding?.text??composeRolloverMessage(recoveryAvailable?state.reloadRecoveryCandidate:state);
    if(effective.value!==effectiveText) effective.value=effectiveText;
    manager.querySelector("[data-cqs-action='open-rollover-review']").hidden=!transferPending&&!recoveryAvailable;
    manager.querySelector("[data-cqs-action='add-schedule']").disabled=!queueScopeReadyForInput()||recoveryAvailable;
    manager.hidden = !state.managerOpen;
    window.__CQS_CONVERSATION_EXPORT__?.setDrawerOpen?.(state.managerOpen);
    if (state.managerOpen && state.managerDirty) {
      renderManagerList();
      state.managerDirty = false;
    }
    if (state.managerOpen) {
      renderRepeatControls(manager);
      renderQueueMessageEditor(manager);
    }

    updateFloatingButton();
    positionManager();
  }

  function getItemIdFromAction(actionEl) {
    return actionEl.closest("[data-cqs-item-id]")?.dataset.cqsItemId || "";
  }

  function editableQueueMessage(item, value=state) {
    return Boolean(item && item.kind!=="rollover" && item.status==="pending" && !item.submission && !item.responseRetry && !item.streamRecovery
      && !(value.running && value.queue[0]===item));
  }

  // Both rows in an adjacent swap must be unsubmitted. The active head
  // and frozen handoff must never move, even if their status is pending.
  function queueMovePair(value,id,delta) {
    if(delta!==-1 && delta!==1) return null;
    const index=value.queue.findIndex(item=>item.id===id);
    const target=index+delta;
    if(index<0 || target<0 || target>=value.queue.length) return null;
    const item=value.queue[index],neighbor=value.queue[target];
    if(!editableQueueMessage(item,value)||!editableQueueMessage(neighbor,value)) return null;
    return {index,target,neighborId:neighbor.id};
  }

  function canMoveQueueMessage(id,delta) {
    const pair=queueMovePair(state,id,delta);
    return Boolean(pair && canEditRepeat(state.queue[pair.index])
      && !state.rolloverJournal?.id && !state.queueMessageEditor?.busy);
  }

  function swapQueueMessage(value,id,delta,expectedNeighborId) {
    const pair=queueMovePair(value,id,delta);
    if(!pair || pair.neighborId!==expectedNeighborId) return false;
    [value.queue[pair.index],value.queue[pair.target]]=[value.queue[pair.target],value.queue[pair.index]];
    return true;
  }

  async function moveQueueMessage(id,delta) {
    if(!canMoveQueueMessage(id,delta)) {renderUi();return false;}
    const scope=state.scopeKey,neighborId=queueMovePair(state,id,delta).neighborId;
    if(state.running) {
      // Synchronous swap of pending rows only; serialize under the live run lease.
      if(!swapQueueMessage(state,id,delta,neighborId)) return false;
      const saved=storageSet(state,scope);
      markManagerDirty();renderUi();
      if(!(await saved)) {showToast("Queue order could not be saved. Check the preserved queue before retrying.");return false;}
      return true;
    }
    state.queueStartEditing=true;
    state.autoRunArmed=false;
    let acquired=false;
    try {
      await state.pendingPersist;
      if(state.storageFault || state.scopeKey!==scope || getScopeKeyForLocation()!==scope) return false;
      const lease=await acquireQueueLease(scope);
      if(!lease.ok) {showToast(leaseFailureMessage(lease),{duration:8000});return false;}
      acquired=true;
      const saved=await storageGet(scope);
      if(!saved || state.storageFault || state.scopeKey!==scope || getScopeKeyForLocation()!==scope) return false;
      applySavedQueueState(saved);
      if(state.rolloverId || state.rolloverJournal?.id || !swapQueueMessage(state,id,delta,neighborId)) {
        showToast("Queue changed; review its current order before moving messages.");
        return false;
      }
      const result=await sendLeaseMessage({type:"CQS_QUEUE_LEASE_SAVE",scopeKey:scope,token:state.leaseToken,snapshot:serializeQueueState(state,scope)});
      if(!result.ok) {
        const latest=await storageGet(scope);
        if(state.scopeKey===scope && getScopeKeyForLocation()===scope) applySavedQueueState(latest||saved);
        showToast("Queue order could not be saved; queue lock unavailable.");
        return false;
      }
      return true;
    } finally {
      if(acquired) await releaseQueueLease(scope);
      state.queueStartEditing=false;
      markManagerDirty();renderUi();requestAutoRun();
    }
  }

  function canEditQueueMessage(item) {
    return editableQueueMessage(item) && canEditRepeat(item) && !state.rolloverJournal?.id
      && !state.queueMessageEditor?.busy;
  }

  function openQueueMessageEditor(item=null) {
    if(state.queueMessageEditor) {
      state.managerTab="queue";openManager(false);
      ensureManager().querySelector("[data-cqs-message-editor-text]").focus();
      showToast("Finish or cancel the current message edit first.");
      return;
    }
    if(!queueScopeReadyForInput() || (item && !canEditQueueMessage(item))) return;
    state.queueMessageEditor={scope:state.scopeKey,id:item?.id||"",original:item?.text||"",busy:false};
    state.managerTab="queue";openManager(false);
    const editor=ensureManager().querySelector("[data-cqs-message-editor-text]");
    editor.value=item?.text||"";
    editor.focus();
    if(item) editor.setSelectionRange(editor.value.length,editor.value.length);
  }

  function renderQueueMessageEditor(manager) {
    const panel=manager.querySelector("[data-cqs-message-editor]");
    const draft=state.queueMessageEditor;
    panel.hidden=!draft;
    if(!draft) return;
    const current=draft.scope===state.scopeKey && draft.scope===getScopeKeyForLocation();
    const item=state.queue.find(x=>x.id===draft.id);
    const available=current && queueScopeReadyForInput() && (draft.id
      ? canEditQueueMessage(item) && item.text===draft.original
      : state.queue.length<state.maxQueue && !(!state.queue.length && state.reloadRecoveryCandidate?.scope===state.scopeKey));
    setTextIfChanged(panel.querySelector("[data-cqs-message-editor-title]"),draft.id?"Edit queued message":"Add queued message");
    const save=panel.querySelector("[data-cqs-action='save-queue-message']");
    setTextIfChanged(save,draft.id?"Save changes":"Add to queue");
    save.disabled=draft.busy||!available;
    panel.querySelector("[data-cqs-action='cancel-queue-message']").disabled=draft.busy;
    panel.querySelector("[data-cqs-message-editor-text]").disabled=draft.busy;
    setTextIfChanged(panel.querySelector("[data-cqs-message-editor-status]"),draft.busy?"Saving…":!available
      ?"Message or conversation changed, or queue is unavailable. Your text is preserved; copy it or cancel."
      :draft.id?"Only this message text changes; repeat count is preserved.":"Enter one or more messages; separate multiple messages with a line containing ---.");
  }

  function closeQueueMessageEditor() {
    state.queueMessageEditor=null;
    ensureManager().querySelector("[data-cqs-message-editor-text]").value="";
    renderUi();
  }

  async function saveQueueMessageEdit(draft,text) {
    const scope=draft.scope;
    const matches=item=>editableQueueMessage(item)&&item.text===draft.original;
    let item=state.queue.find(x=>x.id===draft.id);
    if(!queueScopeReadyForInput() || scope!==state.scopeKey || !canEditRepeat(item) || !matches(item)) return false;
    if(state.running) {
      item.text=text;
      if(!(await storageSet(state,scope))) {
        showToast("Message edit could not be saved. Your edited text is preserved.");
        return false;
      }
      return true;
    }
    // Reread the authoritative idle queue under its lease before editing.
    state.queueStartEditing=true;
    state.autoRunArmed=false;
    let acquired=false;
    try {
      await state.pendingPersist;
      if(state.storageFault || state.scopeKey!==scope || getScopeKeyForLocation()!==scope) return false;
      const lease=await acquireQueueLease(scope);
      if(!lease.ok) {showToast(leaseFailureMessage(lease),{duration:8000});return false;}
      acquired=true;
      const saved=await storageGet(scope);
      if(!saved || state.storageFault || state.scopeKey!==scope || getScopeKeyForLocation()!==scope) return false;
      applySavedQueueState(saved);
      item=state.queue.find(x=>x.id===draft.id);
      if(state.rolloverId || state.rolloverJournal?.id || !matches(item)) return false;
      item.text=text;
      const result=await sendLeaseMessage({type:"CQS_QUEUE_LEASE_SAVE",scopeKey:scope,token:state.leaseToken,snapshot:serializeQueueState(state,scope)});
      if(!result.ok) {
        applySavedQueueState(saved);
        showToast("Message edit could not be saved. Your edited text is preserved.");
        return false;
      }
      return true;
    } finally {
      if(acquired) await releaseQueueLease(scope);
      state.queueStartEditing=false;
      markManagerDirty();renderUi();requestAutoRun();
    }
  }

  async function saveQueueMessageEditor() {
    const draft=state.queueMessageEditor;
    if(!draft || draft.busy || draft.scope!==state.scopeKey || !queueScopeReadyForInput()) return;
    const raw=ensureManager().querySelector("[data-cqs-message-editor-text]").value.trim();
    if(!raw) {showToast("Enter a non-empty message.");return;}
    draft.busy=true;renderUi();
    let saved=false;
    try {
      if(draft.id) saved=await saveQueueMessageEdit(draft,raw);
      else {
        const messages=splitMessages(raw);
        if(!messages.length || messages.length>state.maxQueue-state.queue.length) {showToast("Not enough queue slots. Your message text is preserved.");return;}
        if(!state.queue.length && state.reloadRecoveryCandidate?.scope===state.scopeKey) return;
        const added=addMessages(messages,raw);
        saved=added.length===messages.length && Boolean(await state.pendingPersist);
      }
      if(saved) {
        closeQueueMessageEditor();
        markManagerDirty();renderUi();
        showToast(draft.id?"Queued message updated.":"Message added to queue.");
        requestAutoRun();
      } else showToast("Unable to save this message. Your text is preserved for review.");
    } finally {
      draft.busy=false;renderUi();
    }
  }

  function onManagerInput(event) {
    if (!event.isTrusted || state.queueStartEditing || state.rolloverId || state.rolloverRecovering || state.scopeSwitching || state.scopeKey!==getScopeKeyForLocation()) return;
    if(event.target.closest("[data-cqs-rollover-message]")) renderStartEditState(ensureManager());
  }

  function updatePreviewFromState() {
    const bar = document.getElementById("cqs-preview-bar");
    const preview = bar?.querySelector("[data-cqs-preview-text]");
    if (!preview) return;
    if (state.running) {
      setTextIfChanged(preview, `${getQueueStatusText(state.queue[0]?.status)} ${getRunCurrentIndex()}/${formatSendCount(getRunTotal())}：${shorten(state.queue[0]?.text || "")}`);
    } else if (state.queue.length) {
      if (state.queueStartAt > 0) { renderUi(); return; }
      const prefix = state.pausedReason === "condition-met" ? "Auto Stop: task complete" : state.pausedReason === "error" ? tr("發送暫停，請重試", "Sending paused. Retry") : state.pausedReason === "stopped" ? tr("已停止後續發送", "Future sending stopped") : tr("下一則", "Next");
      setTextIfChanged(preview, `${prefix}：${shorten(state.queue[0]?.text || "")}`);
    }
  }

  // Read the displayed editor, not the saved/effective handoff. Copy must
  // remain available even while a preserved Start message is read-only.
  async function copyRolloverMessage(manager) {
    const input=manager?.querySelector("[data-cqs-rollover-message]");
    if(!input || !input.value) {showToast("There is no Start message to copy.");return false;}
    try {
      await navigator.clipboard.writeText(input.value);
      showToast("Start message copied to clipboard.");
      return true;
    } catch (_) {
      showToast("The browser did not allow copying the Start message.");
      return false;
    }
  }

  async function onCqsClick(event) {
    if (!event.isTrusted) return;
    const actionEl = event.target.closest("[data-cqs-action]");
    if (!actionEl) return;
    const action = actionEl.dataset.cqsAction;

    if (action.startsWith("tab-") && MANAGER_TABS.includes(normalizeManagerTab(action.slice(4)))) {
      const tab=action.slice(4);
      if(!MANAGER_TABS.includes(tab)&&tab!=="auto-stop") return;
      state.managerTab=normalizeManagerTab(tab);
      renderUi();
      return;
    }
    if(action==="open-rollover-review") {state.managerTab="rollover";openManager(false);return;}
    if(action==="add-schedule") {await openSchedulePanel();return;}
    if (action==="toggle-auto-stop") {
      await changeAutoStopSetting(state.autoStopEnabled!==true);
      return;
    }
    if (action==="copy-rollover-message") {
      await copyRolloverMessage(actionEl.closest("#cqs-manager"));
      return;
    }
    if (action==="copy-auto-stop-instruction") {
      try { await navigator.clipboard.writeText(autoStopInstruction()); showToast("Auto Stop instruction copied."); }
      catch (_) { showToast("Select and copy the instruction manually."); }
      return;
    }

    if (action === "recover-rollover" || action === "return-rollover-source") {
      if(action==="recover-rollover" && isConversationScope(state.scopeKey) && !state.queue.length) {
        if(await recoverRolloverDraftAfterReload(true)) return;
        if(state.reloadRecoveryCandidate?.scope===state.scopeKey) return;
      }
      await openRolloverProject(true,action==="return-rollover-source");
      return;
    }
    if (action === "save-rollover-message" || action === "cancel-rollover") {
      await changeRolloverSettings(action, actionEl.closest("#cqs-manager"));
      return;
    }
    if ((state.rolloverId || state.rolloverRecovering) && !["open-manager", "close-manager", "export-diagnostic", "copy-item"].includes(action)) return;
    if (["set-queue-start", "start-queue-now", "cancel-queue-start"].includes(action)) {
      const input = actionEl.closest("#cqs-manager")?.querySelector("[data-cqs-queue-start-input]");
      if (input) await changeQueueStart(action, input);
      return;
    }
    if (state.queueStartEditing && !["open-manager", "close-manager", "export-diagnostic"].includes(action)) return;

    if (action === "open-manager") {
      openManager(false);
      return;
    }

    if (action === "export-diagnostic") {
      await exportQueueDiagnostic();
      return;
    }

    if (action === "close-manager") {
      closeManager();
      return;
    }

    if (action === "add-current") {
      await addCurrentComposerToQueue(true);
      return;
    }
    if (action === "edit-item") {
      const item=state.queue.find(x=>x.id===getItemIdFromAction(actionEl));
      if(canEditQueueMessage(item)) openQueueMessageEditor(item);
      return;
    }
    if (action === "save-queue-message") {
      await saveQueueMessageEditor();
      return;
    }
    if (action === "cancel-queue-message") {
      if(!state.queueMessageEditor?.busy) closeQueueMessageEditor();
      return;
    }

    if (action === "copy-scheduled-item") {
      const id = String(actionEl.closest("[data-cqs-schedule-id]")?.dataset.cqsScheduleId || "");
      const item = state.scheduleItems.find((candidate) => String(candidate.id || "") === id);
      if (!item) return;
      try {
        await navigator.clipboard.writeText(String(item.text || ""));
        showToast(tr("已複製這則定時訊息。", "The scheduled message was copied."));
      } catch (_) {
        showToast(tr("瀏覽器未允許複製，請手動選取文字。", "The browser did not allow copying. Select the text manually."));
      }
      return;
    }

    if (action === "cancel-scheduled-item") {
      const id = String(actionEl.closest("[data-cqs-schedule-id]")?.dataset.cqsScheduleId || "");
      if (!id) return;
      actionEl.disabled = true;
      const response = await sendExtensionMessage({
        type: "CQS_SCHEDULE_CANCEL",
        id,
        scopeKey: state.scopeKey,
      });
      if (!response?.ok) {
        showToast(scheduleReasonMessage(response?.reason));
      } else {
        showToast(tr("已取消這則定時發送。", "Scheduled send canceled."));
      }
      await refreshScheduledItems();
      return;
    }

    if (action === "repeat-unlimited") {
      await changeItemRepeat(getItemIdFromAction(actionEl),"toggle-unlimited",false);
      return;
    }
    if (action === "repeat-minus" || action === "repeat-plus") {
      await changeItemRepeat(getItemIdFromAction(actionEl),action==="repeat-plus"?1:-1,true);
      return;
    }

    if (action === "move-up" || action === "move-down") {
      await moveQueueMessage(getItemIdFromAction(actionEl),action==="move-up"?-1:1);
      return;
    }

    if (action === "copy-item") {
      const id = getItemIdFromAction(actionEl);
      const item = state.queue.find((candidate) => candidate.id === id);
      if (!item) return;
      try {
        await navigator.clipboard.writeText(item.text);
        showToast(tr("已複製這一則訊息。", "This message was copied."));
      } catch (_) {
        showToast(tr("瀏覽器未允許複製，請手動選取文字。", "The browser did not allow copying. Select the text manually."));
      }
      return;
    }

    if (action === "delete-item") {
      const id = getItemIdFromAction(actionEl);
      const index = state.queue.findIndex((item) => item.id === id);
      if (index < 0) return;
      if (state.queue[index].bootstrapPhase || state.queue[index].responseRetry || state.queue[index].streamRecovery || state.running && index === 0) return;
      state.queue.splice(index, 1);
      syncRunTotal();
      storageSet(state);
      markManagerDirty();
      renderUi();
      showToast(tr("已刪除這一則。", "This message was deleted."));
      return;
    }

    if (action === "toggle-model-policy") {
      await changeModelPolicy(!state.useCurrentModel);
      return;
    }

    if (action === "continue") {
      const resume=getQueueResumeState(state);
      if (!resume.enabled || state.scopeKey !== getScopeKeyForLocation()) return;
      if (state.storageFault) { showToast(state.lastError || "Extension storage unavailable"); return; }
      if(resume.stalled) {
        // Stop only the local wait loop; do not click native Stop or replay
        // the already accepted message. Restart through the leased path.
        const scope=state.scopeKey,promise=state.runPromise;
        state.runStopCause="completion-timeout";
        state.abort=true;
        if(runningLeaseExpired(state)) markLeaseInterrupted(state.leaseFailure||"lease-lost");
        showToast("Retrying queue wait; the submitted response is preserved.");
        if(promise) await Promise.resolve(promise).catch(()=>{});
        await wait(0);
        if(scope!==state.scopeKey || scope!==getScopeKeyForLocation() || state.userStopped || state.storageFault) return;
        if(state.running || state.runPromise) {renderUi();return;}
        if(state.queue[0]?.status==="awaiting-response" && state.pausedReason==="error") await retryAwaitingResponse();
        else requestAutoRun();
        renderUi();
        return;
      }
      if(!state.pausedReason && state.userStopped && state.queue.length) state.pausedReason="stopped";
      if(!state.pausedReason && state.leaseFailure && !state.userStopped) {
        state.leaseRetryAt=0;state.leaseFailure="";state.leaseFailureCount=0;
        if(state.leaseRetryTimer) clearTimeout(state.leaseRetryTimer);
        state.leaseRetryTimer=null;
        requestAutoRun();renderUi();return;
      }
      if (findConversationLimitNotice()) {
        // Retry on an exhausted chat means continuation, never resetting an
        // uncertain submission to pending or sending another prompt there.
        await retryConversationRollover(true);
        return;
      }
      if (state.pausedReason==="condition-met") { await changeAutoStopSetting(undefined,true); return; }
      if (bootstrapRetryCandidate(state,state.scopeKey,location.pathname)) {
        if(await retryBootstrapExecution(true)) return;
        // Preserve explicit review/rebase for a stale pre-click snapshot.
        if(!preparedRetryNeedsReview(state.queue[0])) {
          showToast("Start acknowledgement could not be verified. Queue and draft preserved.");
          return;
        }
      }
      if (state.queue[0]?.status==="awaiting-response") {
        autoRetry.count=0;autoRetry.exhausted=false;autoRetry.observedKey="";autoRetry.observedAt=0;
        await retryAwaitingResponse();
        return;
      }
      if (preparedRetryNeedsReview(state.queue[0]) || (state.queue[0]?.kind==="rollover" && ["prepared","uncertain"].includes(state.queue[0]?.status))) {
        await retryStalePrepared();
        return;
      }
      const uncertain = state.queue.filter(item => item.status === "uncertain");
      if (uncertain.length) {
        if (!window.confirm(tr("請確認這些訊息尚未送出，再重新發送。", "Some messages may already have been sent. Confirm that you checked the conversation and want to retry them."))) return;
        for (const item of uncertain) { item.status = "pending"; item.submission=null; item.waitStartedAt=0; }
      }
      state.pausedReason = "";
      state.lastError = "";
      state.lastFailureCode = "";
      state.userStopped = false;
      state.leaseFailure = "";
      state.leaseFailureCount = 0;
      state.leaseRetryAt = 0;
      if (state.leaseRetryTimer) clearTimeout(state.leaseRetryTimer);
      state.leaseRetryTimer = null;
      if (await storageSet(state)) requestAutoRun();
      renderUi();
      return;
    }

    if (action === "stop") {
      state.userStopped = true;
      state.abort = true;
      showToast(tr("已停止後續發送；目前正在生成的回覆不會被中斷。", "Future queue sending was stopped. The response currently being generated will not be interrupted."));
      renderUi();
      return;
    }

    if (action === "undo-add") {
      undoLastAdd();
      return;
    }

    if (action === "clear") {
      if (!confirm(state.running?"The queue is running. Clear regular messages and stop future sends?":"Clear all regular queued messages? One-time scheduled sends are kept.")) return;
      state.queue = [];
      state.queueStartAt = 0;
      syncRunTotal();
      state.abort = state.running;
      state.userStopped = state.running;
      state.lastError = tr("已清空佇列。", "The queue was cleared.");
      state.lastUndo = null;
      state.autoRunArmed = false;
      state.pausedReason = "";
      storageSet(state);
      markManagerDirty();
      showToast(tr("已清空佇列。", "The queue was cleared."));
      renderUi();
    }
  }

  function requestAutoRun() {
    if (state.rolloverJournal?.id || state.userStopped || state.rolloverId || state.rolloverRecovering || state.storageFault || state.pausedReason || state.autoRunArmed || state.runPromise || state.queue.some(item => item.status === "uncertain") || !state.queue.length || state.running || state.scheduledSendActive || state.scopeSwitching || state.queueStartEditing || queueStartPending()) return;
    if (state.leaseRetryAt > Date.now()) return;
    state.autoRunArmed = true;
    renderUi();
    setTimeout(() => {
      if (state.autoRunArmed && !state.rolloverJournal?.id && !state.userStopped && !state.rolloverId && !state.rolloverRecovering && !state.pausedReason && !state.running && !state.runPromise && state.queue.length && !state.scopeSwitching && !state.queueStartEditing && !queueStartPending()) {
        state.autoRunArmed = false;
        const promise = startQueue();
        state.runPromise = promise;
        Promise.resolve(promise).catch(error => {
          state.pausedReason = "error";
          state.lastFailureCode = classifyQueueError(error, state.queueWaitReason, state.storageFault);
          captureQueueDiagnostic("queue-start-error", state.lastFailureCode);
          console.error("[CQS] queue start failed: " + state.lastFailureCode);
          renderUi();
        }).finally(() => {
          if (state.runPromise === promise) state.runPromise = null;
          renderUi();
        });
      } else {
        state.autoRunArmed = false;
      }
    }, 120);
  }

  function canChangeModelPolicy() {
    return queueScopeReadyForInput() && !state.running && !state.runPromise && !state.scheduledSendActive
      && !state.reloadRecoveryCandidate && !state.queue.some(item=>item.bootstrapPhase||["sending","uncertain","awaiting-response"].includes(item.status));
  }

  function canResumeReasoningPause(value) {
    const head=value.queue[0];
    return value.pausedReason==="error" && value.lastFailureCode==="reasoning-high-unavailable"
      && !value.userStopped && !value.rolloverId && !value.rolloverJournal?.id
      && value.scopeKey===getScopeKeyForLocation() && !value.storageFault
      && Boolean(head && (head.status==="pending"&&!head.submission&&!normalizeText(getComposerText())
        || head.status==="prepared"&&ownsPreparedComposer(head)))
      && isConversationReadyToSubmit();
  }

  async function changeModelPolicy(enabled) {
    if(!canChangeModelPolicy()) return;
    const scope=state.scopeKey, path=location.pathname, previous=state.useCurrentModel===true;
    if(enabled && !window.confirm("Use the model currently selected in ChatGPT instead of forcing High for this queue and its automatic continuation chats? You can restore Require High in Automation. One-time scheduled sends still require High.")) return;
    if(!canChangeModelPolicy() || state.scopeKey!==scope || location.pathname!==path) return;
    state.queueStartEditing=true;
    state.autoRunArmed=false;
    let acquired=false;
    try {
      await state.pendingPersist;
      if(state.storageFault||state.scopeKey!==scope||getScopeKeyForLocation()!==scope||location.pathname!==path) return;
      const lease=await acquireQueueLease(scope);
      if(!lease.ok){showToast(leaseFailureMessage(lease),{duration:8000});return;}
      acquired=true;
      const saved=await storageGet(scope);
      if(!saved||state.storageFault||state.scopeKey!==scope||getScopeKeyForLocation()!==scope||location.pathname!==path) return;
      applySavedQueueState(saved);
      if(state.useCurrentModel!==previous || state.rolloverId || state.rolloverJournal?.id || state.reloadRecoveryCandidate
        || state.queue.some(item=>item.bootstrapPhase||["sending","uncertain","awaiting-response"].includes(item.status))) return;
      state.useCurrentModel=enabled===true;
      if(canResumeReasoningPause(state) && (enabled?currentModelReady():reasoningEffortStatus()==="high")) {
        state.pausedReason="";state.lastFailureCode="";state.lastError="";
      }
      const result=await sendLeaseMessage({type:"CQS_QUEUE_LEASE_SAVE",scopeKey:scope,token:state.leaseToken,snapshot:serializeQueueState(state,scope)});
      if(!result.ok) {applySavedQueueState(saved);showToast("Model selection setting was not saved.");return;}
      showToast(enabled?"Using current ChatGPT model for this queue.":"Require High restored.");
    } finally {
      if(acquired) await releaseQueueLease(scope);
      state.queueStartEditing=false;
      markManagerDirty();renderUi();requestAutoRun();
    }
  }

  function queueScopeReadyForInput() {
    return state.initialized
      && !state.rolloverJournal?.id
      && !state.rolloverId && !state.rolloverRecovering
      && !state.storageFault
      && !state.scopeSwitching
      && !state.queueStartEditing
      && Boolean(state.scopeKey)
      && getScopeKeyForLocation() === state.scopeKey;
  }

  async function ensureQueueScopeReadyForInput(timeoutMs = 5000) {
    if (queueScopeReadyForInput()) return true;
    await switchQueueScopeIfNeeded();
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      if (queueScopeReadyForInput()) return true;
      await wait(80);
      await switchQueueScopeIfNeeded();
    }
    return false;
  }

  async function addCurrentComposerToQueue(promptWhenEmpty=false) {
    if(manualPasteBlocksComposer()){showToast(manualAttachmentGuardMessage,{duration:8000});return false;}
    if(!state.queue.length&&state.reloadRecoveryCandidate?.scope===state.scopeKey) {showToast("Recover the preserved queue before adding messages.");return;}
    const dictation = await finishDictationBeforeQueue();
    if (!dictation.ok) return false;

    if (!queueScopeReadyForInput()) {
      showToast(tr("聊天室正在切換，請稍候再加入佇列。", "The conversation is switching. Wait a moment before adding to the queue."));
      void switchQueueScopeIfNeeded();
      return false;
    }
    if(manualPasteBlocksComposer()){showToast(manualAttachmentGuardMessage,{duration:8000});return false;}
    const raw = getComposerText().trim();
    const messages = splitMessages(raw);
    if (!messages.length) {
      if(promptWhenEmpty) openQueueMessageEditor();
      else showToast(tr("輸入框沒有內容，無法加入佇列。", "The composer is empty, so nothing can be queued."));
      return false;
    }
    const added = addMessages(messages, raw);
    if (added.length > 0) {
      if (!(await state.pendingPersist)) return false;
      clearComposerText();
      const suffix = messages.length > added.length ? tr("，其餘超過上限未加入", "; remaining messages exceeded the limit") : "";
      showToast(tr("已加入 {count} 則{suffix}，會自動接續送出。", "Added {count} message(s){suffix}. They will send automatically.", { count: added.length, suffix }), {
        label: tr("復原", "Undo"),
        action: "undo-add",
        duration: 5000,
      });
      requestAutoRun();
      return true;
    }
    return false;
  }

  function addMessages(messages, rawTextForUndo = "", options = {}) {
    state.lastError = "";
    const clean = messages.map((text) => String(text || "").trim()).filter(Boolean);
    if (clean.length === 0) {
      state.lastError = tr("沒有可加入的內容。", "There is no content to add.");
      showToast(state.lastError);
      renderUi();
      return [];
    }

    const room = state.maxQueue - state.queue.length;
    if (room <= 0) {
      state.lastError = tr("佇列已滿，最多 {max} 則。", "The queue is full. Maximum: {max} messages.", { max: state.maxQueue });
      showToast(state.lastError);
      renderUi();
      return [];
    }

    const normalizedKind = options.kind === "handoff" || options.kind === "saved-prompt" ? options.kind : "";
    const accepted = clean.slice(0, room).map((text) => ({
      id: uid(),
      text,
      kind: normalizedKind,
      promptId: normalizedKind === "saved-prompt" ? String(options.promptId || "") : "",
      repeatRemaining: 1,
      status: "pending",
    }));
    state.queue.push(...accepted);
    // Adding more work must not silently retry an existing paused submission.
    if (state.running && accepted.length > 0) syncRunTotal();
    state.lastUndo = {
      ids: accepted.map((item) => item.id),
      rawText: rawTextForUndo || accepted.map((item) => item.text).join("\n---\n"),
      createdAt: Date.now(),
    };
    if (clean.length > room) state.lastError = tr("只加入前 {room} 則，最多 {max} 則。", "Only the first {room} messages were added. Maximum: {max}.", { room, max: state.maxQueue });
    storageSet(state);
    markManagerDirty();
    renderUi();
    return accepted;
  }

  function undoLastAdd() {
    const undo = state.lastUndo;
    if (!undo?.ids?.length) {
      showToast(tr("沒有可復原的加入動作。", "There is no queue action to undo."));
      return;
    }

    const ids = new Set(undo.ids);
    if (state.running && state.queue[0] && ids.has(state.queue[0].id)) {
      showToast(tr("目前這則已開始處理，無法復原。可先停止後續發送，再管理剩餘佇列。", "This message has already started and cannot be undone. Stop future sending, then manage the remaining queue."), { duration: 4200 });
      return;
    }
    const before = state.queue.length;
    state.queue = state.queue.filter((item) => !ids.has(item.id));
    const removed = before - state.queue.length;
    syncRunTotal();
    state.lastUndo = null;
    if (!state.running && state.queue.length === 0) state.autoRunArmed = false;

    try {
      const currentText = getComposerText().trim();
      if (!currentText) {
        setComposerText(undo.rawText);
        showToast(removed ? tr("已復原，文字已放回輸入框。", "Undone. The text was restored to the composer.") : tr("佇列已無該內容，文字已放回輸入框。", "The item was no longer in the queue, but its text was restored to the composer."));
      } else {
        showToast(removed ? tr("已從佇列移除；輸入框已有文字，未覆蓋。", "Removed from the queue. Existing composer text was not overwritten.") : tr("佇列已無該內容。", "The item is no longer in the queue."));
      }
    } catch (_) {
      showToast(removed ? tr("已從佇列移除。", "Removed from the queue.") : tr("佇列已無該內容。", "The item is no longer in the queue."));
    }

    storageSet(state);
    markManagerDirty();
    renderUi();
  }

  function showToast(message, options = {}) {
    let toast = getOwnedUi("cqs-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "cqs-toast";
    ownedUi.add(toast);
      toast.addEventListener("click", onCqsClick);
      document.documentElement.appendChild(toast);
    }

    toast.textContent = "";
    const messageEl = document.createElement("span");
    messageEl.className = "cqs-toast-message";
    messageEl.textContent = String(message);
    toast.appendChild(messageEl);

    if (options.action) {
      const actionButton = document.createElement("button");
      actionButton.type = "button";
      actionButton.dataset.cqsAction = String(options.action);
      actionButton.textContent = String(options.label || tr("操作", "Action"));
      toast.appendChild(actionButton);
    }

    toast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, options.duration || 2400);
  }

  function clearComposerIfMatches(text) {
    if (normalizeText(getComposerText()) === normalizeText(text)) clearComposerText();
  }

  // Exact native length-limit notice, not a rate limit, generated Markdown,
  // user prompt, arbitrary error, or a generic "new chat" control.
  const LENGTH_NOTICE = "You've reached the maximum length for this conversation, but you can keep talking by starting a new chat.";
  class QueueHardTimeoutError extends Error {
    constructor() {super("Queue hard timeout: open a new conversation");this.name="QueueHardTimeoutError";}
  }
  function throwIfQueueHardTimeout() {
    if(!state.scheduledSendActive && state.running && timeoutRolloverReceipt(state,state.scopeKey,location.pathname))
      throw new QueueHardTimeoutError();
  }

  class ConversationLimitError extends Error {
    constructor() { super("Conversation length limit reached"); this.name = "ConversationLimitError"; }
  }

  function findConversationLimitNotice() {
    // A native banner may be inside an assistant response shell or outside
    // main/transcript. Never accept text inside actual message Markdown.
    // Actual 0.9.23 diagnostic: ChatGPT renders this native error inside
    // <aside role="alert">, a sibling of the in_progress turn. Exclude
    // ordinary sidebars, not native alerts. Keep message content excluded.
    const excluded = "pre,code,textarea,nav,aside:not([role='alert']),[contenteditable='true'],[data-accepted-prompt-id],[data-user-message-bubble],[data-markdown-text-style],[data-markdown-text-tone='user-message'],[data-dil-response],[data-message-author-role='user'],[data-message-role='user'],[data-author-role='user'],[data-turn='user']";
    const assistant = "[data-chatgpt-assistant-response],[data-message-author-role='assistant'],[data-message-role='assistant'],[data-author-role='assistant']";
    const roots = document.querySelectorAll("[data-rail-chat-transcript],main,[role='main'],[role='alert']");
    let textOnly = null;
    const seen = new Set();
    // Also inspect portal banners. Outside the main roots require the
    // exact native button paired with the exact notice in a small row.
    for (const root of [...roots, document.body].filter(Boolean)) {
      for (const node of root.querySelectorAll("div,span,p")) {
        if (seen.has(node) || node.children.length || node.textContent.trim() !== LENGTH_NOTICE) continue;
        seen.add(node);
        if (!isVisible(node) || isCqsUi(node) || node.closest(excluded)) continue;
        const shell = node.closest(assistant);
        for (let row = node.parentElement, depth = 0; row && depth < 6 && (row !== root || row.matches?.("[role='alert']")); row = row.parentElement, depth++) {
          if (row === document.body || row === document.documentElement || row.matches?.("main,[role='main'],[data-rail-chat-transcript],[data-talvt-turn-state]")) break;
          // Do not match a generic new-chat button elsewhere in the page.
          if (shell && !shell.contains(row)) break;
          const matches = [...row.querySelectorAll("button")].filter(btn => btn.textContent.trim() === "Start new chat" && isVisible(btn) && !isCqsUi(btn) && !btn.closest(excluded) && !btn.disabled && btn.getAttribute("aria-disabled") !== "true");
          if (matches.length === 1) {
            const button = matches[0];
            // Restrict the common ancestor to exactly the banner and action;
            // this excludes an unrelated button in a larger transcript row.
            if (row.textContent.replace(/\s+/g," ").trim() === LENGTH_NOTICE + " Start new chat"
              || row.textContent.replace(/\s+/g," ").trim() === LENGTH_NOTICE + "Start new chat") return {node,button};
          }
          // A native alert must not borrow a new-chat button from outside it.
          if (row.matches?.("[role='alert']")) break;
        }
        // Text-only warnings inside a response shell or outside native chat
        // roots need additional evidence; otherwise quoted text could trigger.
        if (!shell && root !== document.body && !textOnly) textOnly = {node,button:null};
      }
    }
    return textOnly;
  }
  function throwIfConversationLimit() {
    if (findConversationLimitNotice()) throw new ConversationLimitError();
  }

  function projectSegment(path) {
    return /^\/g\/(g-p-[A-Za-z0-9_-]+)(?:\/|$)/.exec(String(path||""))?.[1] || "";
  }

  function canonicalProjectId(segment) {
    // ChatGPT project links may append a display-name slug to the ID.
    // Normalize only a complete 32-hex ID or UUID, never arbitrary prefixes.
    const m=/^(g-p-(?:[a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}))(?:-[A-Za-z0-9_-]+)?$/i.exec(String(segment||""));
    return m ? m[1].toLowerCase() : String(segment||"");
  }

  function sameProject(a,b) {
    return Boolean(a && b && canonicalProjectId(a)===canonicalProjectId(b));
  }

  function projectFromConversationPath(path) {
    const m = /^\/g\/(g-p-[A-Za-z0-9_-]+)(?:\/[^/]+)?\/c\/([A-Za-z0-9_-]{8,})\/?$/.exec(String(path || ""));
    return m ? m[1] : "";
  }

  function isStandaloneConversationPath(path) {
    return /^\/c\/[A-Za-z0-9_-]{8,}\/?$/.test(String(path||""));
  }

  // A bare /c/ URL alone does not establish that a conversation is outside
  // a project. Only an explicit local user decision authorizes that route.
  function isVerifiedProjectDraft(path, project) {
    if(project==="standalone") return path==="/";
    const m=/^\/g\/(g-p-[A-Za-z0-9_-]+)(?:\/project)?\/?$/.exec(String(path||""));
    return Boolean(m && sameProject(m[1],project));
  }

  function validRolloverJournal(journal) {
    if (!journal?.id || !Number.isFinite(journal.createdAt)) return false;
    if(journal.project==="standalone") {
      const m=/^\/c\/([A-Za-z0-9_-]{8,})\/?$/.exec(String(journal.sourcePath||""));
      return Boolean(journal.standaloneConfirmed===true&&m&&journal.scope==="conversation:"+m[1]);
    }
    const m=/^\/g\/(g-p-[A-Za-z0-9_-]+)(?:\/[^/]+)?\/c\/([A-Za-z0-9_-]{8,})\/?$/.exec(String(journal.sourcePath||""));
    return Boolean(m && sameProject(m[1],journal.project) && journal.scope==="conversation:"+m[2]);
  }

  function rolloverProjectPath(journal) {
    return validRolloverJournal(journal) ? (journal.project==="standalone"?"/":"/g/"+projectSegment(journal.sourcePath)+"/project") : "";
  }

  function canFallbackToProject(journal,path,now=Date.now()) {
    const segment=projectSegment(path);
    if(journal?.project==="standalone") return false;
    return Boolean(validRolloverJournal(journal) && journal.navigationIntent===true && !journal.fallbackAt
      && journal.createdAt<=now+60000
      && path!==journal.sourcePath && !/\/c\/[A-Za-z0-9_-]{8,}(?:\/|$)/.test(path)
      && !isVerifiedProjectDraft(path,journal.project)
      && (sameProject(segment,journal.project) || (!segment && path==="/")));
  }

  function rolloverJournalKey() { return "cqs_rollover_tab_v1:" + state.tabId; }

  function rolloverJournalAppliesToRoute(journal,scope,path,allowDestination) {
    if(!validRolloverJournal(journal)) return false;
    if(scope===journal.scope && path===journal.sourcePath) return true;
    // A prepared journal alone is not proof of a navigation initiated by CQS.
    return Boolean(allowDestination && isDraftScope(scope)
      && Number.isFinite(journal.sameTabNavigationAt) && journal.sameTabNavigationAt>=journal.createdAt
      && isVerifiedProjectDraft(path,journal.project));
  }

  async function readRolloverJournalForScope(scope,allowDestination) {
    const journal=await storageReadKey(rolloverJournalKey());
    return rolloverJournalAppliesToRoute(journal,scope,location.pathname,allowDestination)?journal:null;
  }

  function autoStopInstruction() {
    return "Khi tất cả công việc đã thực sự hoàn tất về mặt code (tức không tính các yêu cầu kiểm thử thực tế hoặc cần thao tác thủ công), hãy ghi `[CHATQUEUE:DONE]` trên một dòng riêng ở cuối câu trả lời. Không sử dụng mã này khi vẫn còn công việc chưa hoàn thành.";
  }

  // Preserve the editable start message; only the generated outgoing handoff
  // gets the instruction. Repeated rollover must never accumulate suffixes.
  function composeRolloverMessage(value) {
    const raw=String(value.newConversationMessage || "").trim();
    const instruction=autoStopInstruction();
    return raw && value.autoStopEnabled===true && !raw.endsWith(instruction)
      ? raw+"\n\n"+instruction : raw;
  }

  // A transaction owns an immutable copy of its source configuration.
  // Do not derive the outgoing prompt from the DOM, the latest chat or a
  // different tab's settings after navigation.
  function makeRolloverBinding(value,scope) {
    return {scope,raw:String(value.newConversationMessage||""),autoStopEnabled:value.autoStopEnabled===true,text:composeRolloverMessage(value)};
  }

  function rolloverBindingMatches(value,marker) {
    const binding=marker?.binding;
    if(!binding) return true; // legacy journals remain recoverable
    return Boolean(binding.scope===marker.scope && typeof binding.raw==="string"
      && typeof binding.text==="string" && (binding.text.trim() || Boolean(marker.timeoutRecovery))
      && binding.raw===String(value.newConversationMessage||"")
      && binding.autoStopEnabled===(value.autoStopEnabled===true)
      && binding.text===composeRolloverMessage(value));
  }

  // The source transaction is immutable. Once staged in its verified target,
  // the live Auto Stop preference may change without editing the frozen prompt.
  // Validate the original prompt using the binding's original flag, not the
  // target's current flag. Legacy markers only accept either exact composition.
  function bootstrapAckText(text) {
    return String(text||"").trim()+"\n\nChỉ ghi nhận thông tin, chưa thực hiện";
  }

  function rolloverTargetPromptMatches(value,marker,item) {
    if(!marker?.id || item?.kind!=="rollover" || item.id!=="rollover-"+marker.id) return false;
    const binding=marker.binding;
    if(binding) {
      return typeof binding.autoStopEnabled==="boolean"
        && rolloverBindingMatches({...value,autoStopEnabled:binding.autoStopEnabled},marker)
        && item.text.trim()===(item.bootstrapPhase==="ack"?bootstrapAckText(binding.text):binding.text);
    }
    return [false,true].some(enabled=>{
      const text=composeRolloverMessage({...value,autoStopEnabled:enabled});
      return item.text.trim()===(item.bootstrapPhase==="ack"?bootstrapAckText(text):text);
    });
  }

  // An already accepted execution step is NOT a new pending handoff.
  // Only the exact one-shot bootstrap execution with an original ack receipt
  // and remaining ordinary work may be superseded at a native context limit.
  // Keep this pure validation identical in content and background.
  function interruptedExecutionReceipt(value) {
    const head=value?.queue?.[0], sent=head?.submission, ack=head?.bootstrapReceipt;
    // A normal one-shot Start can hit a terminal native context limit.
    // Its accepted receipt can retain the pre-migration draft route.
    if(head?.kind==="rollover" && !head.bootstrapPhase && !head.bootstrapReceipt
      && head.id && head.text?.trim() && ["awaiting-response","uncertain"].includes(head.status)
      && sent && sent.prepared!==true && /^user:(?:id|virtual):/.test(sent.acceptedUserKey||"")
      && value.scopeKey?.startsWith("conversation:") && !value.rolloverDraft?.id && !value.rolloverTransfer?.id
      && !value.userStopped && !["stopped","condition-met"].includes(value.pausedReason)
      && (value.lastFailureCode||value.failureCode)==="conversation-length-limit"
      && value.queue.length>=2 && value.queue.slice(1).every(item=>item.kind!=="rollover" && ["pending","waiting"].includes(item.status) && !item.submission)) {
      const path=value.scopePath||value.savedPath||sent.path;
      const route=String(path||"").match(/(?:^|\/)c\/([A-Za-z0-9_-]{8,})(?:\/|$)/);
      const project=p=>String(p||"").match(/^\/g\/(g-p-[A-Za-z0-9_-]+)(?:\/|$)/)?.[1]||"";
      const same=sent.scopeKey===value.scopeKey && sent.path===path;
      const migrated=/^draft-tab:\d+$/.test(sent.scopeKey||"") &&
        (project(path)?project(sent.path)===project(path):sent.path==="/" && /^\/c\//.test(path));
      if(route && value.scopeKey==="conversation:"+route[1] && (same||migrated))
        return {id:head.id,scope:value.scopeKey,path,userKey:sent.acceptedUserKey,ackKey:"",initialHandoff:true};
    }
    if(!head || head.kind!=="rollover" || head.bootstrapPhase!=="execute"
      || head.text!=="hãy thực hiện" || !head.id || !["awaiting-response","uncertain"].includes(head.status)
      || !sent || sent.prepared===true || !ack || !value.scopeKey?.startsWith("conversation:")
      || sent.scopeKey!==value.scopeKey || ack.scope!==value.scopeKey || !sent.path || ack.path!==sent.path
      || !/^user:(?:id|virtual):/.test(sent.acceptedUserKey||"")
      || !/^user:(?:id|virtual):/.test(ack.userKey||"") || ack.userKey===sent.acceptedUserKey
      || value.rolloverDraft?.id || value.rolloverTransfer?.id
      || value.queue.length<2 || value.queue.slice(1).some(item=>item.kind==="rollover" || !["pending","waiting"].includes(item.status) || item.submission)) return null;
    return {id:head.id,scope:value.scopeKey,path:sent.path,userKey:sent.acceptedUserKey,ackKey:ack.userKey};
  }

  // A committed transfer archives only attempts that existed at commit.
  // A later submission in the same source conversation is new work.
  function archivedRolloverAttempt(value,item) {
    const transfer=value.rolloverTransfer;
    if(!transfer?.id || !["sending","uncertain","awaiting-response"].includes(item?.status)) return false;
    const sentAt=Number(item.submission?.submittedAt), committedAt=Number(transfer.at);
    return !(Number.isFinite(sentAt)&&Number.isFinite(committedAt)&&committedAt>0&&sentAt>committedAt);
  }

  function lengthReplayReceipt(value,scope,path) {
    const head=value?.queue?.[0],sent=head?.submission;
    if(!head?.id || !head.text?.trim() || head.kind==="rollover" || head.streamRecovery || head.responseRetry
      || value.scopeKey!==scope || !scope?.startsWith("conversation:") || value.userStopped
      || ["stopped","condition-met"].includes(value.pausedReason) || archivedRolloverAttempt(value,head)
      || !["sending","uncertain","awaiting-response"].includes(head.status)
      || !sent || sent.prepared===true || sent.scopeKey!==scope || sent.path!==path
      || !Number.isFinite(sent.submittedAt) || sent.submittedAt<=0
      || !/^user:(?:id|virtual):/.test(sent.acceptedUserKey||"")) return null;
    return {id:head.id,scope,path,userKey:sent.acceptedUserKey,submittedAt:sent.submittedAt};
  }

  function lengthReplayMatches(value,journal) {
    const proof=journal?.lengthRecovery;
    if(!proof || journal.timeoutRecovery || journal.interruptedExecution || proof.scope!==journal.scope || proof.path!==journal.sourcePath) return false;
    const actual=lengthReplayReceipt(value,proof.scope,proof.path);
    return Boolean(actual && (value.failureCode||value.lastFailureCode)==="conversation-length-limit"
      && ["id","scope","path","userKey","submittedAt"].every(k=>actual[k]===proof[k]));
  }

  const HARD_QUEUE_TIMEOUT_MS=1800000;
  function timeoutRolloverReceipt(value,scope,path,now=Date.now()) {
    const head=value?.queue?.[0];
    if(!head?.id || !head.text?.trim() || value.scopeKey!==scope || !scope?.startsWith("conversation:")
      || value.userStopped || ["stopped","condition-met"].includes(value.pausedReason)
      || archivedRolloverAttempt(value,head) || (value.queueStartAt && value.queueStartAt>now)
      || !["pending","waiting","prepared","sending","uncertain","awaiting-response"].includes(head.status)
      || value.queue.slice(1).some(row=>row.kind==="rollover" || row.submission || !["pending","waiting"].includes(row.status))) return null;
    const sent=head.streamRecovery?.originalSubmission?.submittedAt?head.streamRecovery.originalSubmission:head.responseRetry?.previousSubmission?.submittedAt?head.responseRetry.previousSubmission:head.submission?.submittedAt?head.submission:null;
    if(sent && (sent.scopeKey!==scope || sent.path!==path)) {
      // The first accepted send may retain its original draft receipt
      // after atomic draft-to-conversation lease migration.
      const project=p=>String(p||"").match(/^\/g\/(g-p-[A-Za-z0-9_-]+)(?:\/|$)/)?.[1]||"";
      if(!/^draft-tab:\d+$/.test(sent.scopeKey||"") || !sent.acceptedUserKey
        || (project(path)?project(sent.path)!==project(path):sent.path!=="/")) return null;
    }
    // A recovery message for a previous stream error must not start a
    // new clock for the original, still-unsent logical queue command.
    const since=Number(head.streamRecovery?.beforeSend && head.waitStartedAt
      ? head.waitStartedAt : sent?.submittedAt || head.waitStartedAt);
    if(!Number.isFinite(since) || since<=0 || now-since<HARD_QUEUE_TIMEOUT_MS) return null;
    if(head.kind==="rollover" && !value.newConversationMessage?.trim()) return null;
    return {id:head.id,scope,path,since};
  }

  function timeoutJournalMatches(value,journal,now=Date.now()) {
    const proof=journal?.timeoutRecovery;
    if(!proof || journal.interruptedExecution || journal.scope!==proof.scope || journal.sourcePath!==proof.path) return false;
    const receipt=timeoutRolloverReceipt(value,proof.scope,proof.path,now);
    return Boolean(receipt && ["id","scope","path","since"].every(k=>receipt[k]===proof[k]));
  }

  function rolloverSourceHandoffAllowed(value,journal) {
    if(journal?.timeoutRecovery) return !journal.lengthRecovery && timeoutJournalMatches(value,journal);
    if(journal?.lengthRecovery) return lengthReplayMatches(value,journal);
    const proof=journal?.interruptedExecution;
    if(!Array.isArray(value?.queue)) return false;
    if(!value.queue.some(item=>item.kind==="rollover")) return !proof;
    const receipt=interruptedExecutionReceipt(value);
    return Boolean(receipt && proof && journal.scope===receipt.scope && journal.sourcePath===receipt.path
      && ["id","scope","path","userKey","ackKey","initialHandoff"].every(key=>proof[key]===receipt[key]));
  }

  // At a terminal native length alert, the mounted transcript may expose
  // another (older or newer) user bubble instead of the accepted execution.
  // A durable same-route receipt can authorize moving only never-sent work.
  // It does NOT prove completion or authorize resending the old execution.
  function interruptedExecutionSourceVerified(value,execution,scope,path,evidence) {
    if(!execution || value.scopeKey!==scope || execution.scope!==scope || execution.path!==path
      || !rolloverSourceHandoffAllowed(value,{scope,sourcePath:path,interruptedExecution:execution})
      || !evidence.currentView) return false;
    if(execution.initialHandoff===true) return Boolean(
      (value.lastFailureCode||value.failureCode)==="conversation-length-limit" && evidence.nativeLengthAlert
      && !evidence.busy && !evidence.draft);
    if(evidence.liveKey===execution.userKey) return true;
    return Boolean(value.lastFailureCode==="conversation-length-limit" && evidence.nativeLengthAlert
      && !evidence.busy && !evidence.draft && !evidence.latestAssistant);
  }

  // A source may retain ONE ambiguous attempt after a successful transfer.
  // That receipt is not new work and must never generate another handoff.
  function hasUntransferredRolloverWork(value) {
    if(!value.queue?.length) return false;
    if(!value.rolloverTransfer?.id) return true;
    return value.queue.some(item=>!archivedRolloverAttempt(value,item)
      || item.repeatRemaining==="unlimited" || normalizeRepeatRemaining(item.repeatRemaining)>1);
  }

  function planRollover(saved, id, newScope, marker=null) {
    if(marker && (marker.id!==id || saved.scopeKey!==marker.scope || !rolloverBindingMatches(saved,marker))) return null;
    if(marker?.timeoutRecovery) return planTimeoutRollover(saved,id,newScope,marker);
    const text = marker?.binding?.text ?? composeRolloverMessage(saved);
    if (!text || saved.rolloverId !== id || saved.pausedReason !== "error" || !Array.isArray(saved.queue)
      || !hasUntransferredRolloverWork(saved) || !rolloverSourceHandoffAllowed(saved,marker)) return null;
    const retained=[], pending=[];
    for (const item of saved.queue) {
      const remaining=normalizeRepeatRemaining(item.repeatRemaining);
      if(item.streamRecovery) {
        const recovery=item.streamRecovery,attempted=["sending","uncertain","awaiting-response"].includes(item.status);
        if(attempted) retained.push({...item,repeatRemaining:1,status:"uncertain",streamRecovery:null,responseRetry:null});
        else if(!recovery.beforeSend && recovery.originalSubmission) retained.push({...item,text:recovery.originalText,repeatRemaining:1,status:"uncertain",submission:recovery.originalSubmission,streamRecovery:null,responseRetry:null});
        const left=recovery.beforeSend?remaining:remaining==="unlimited"?"unlimited":remaining-1;
        if(left==="unlimited"||left>0) pending.push({...item,id:item.id+"-rollover-"+id,text:recovery.originalText,repeatRemaining:left,status:"pending",submission:null,streamRecovery:null,responseRetry:null,waitStartedAt:0});
        continue;
      }
      if (["sending","uncertain","awaiting-response"].includes(item.status)) {
        // Preserve only the possibly submitted attempt in the source; all
        // never-attempted repetitions travel with the continuation.
        retained.push({...item,repeatRemaining:1,status:"uncertain",submission:item.submission||null});
        const replay=marker?.lengthRecovery?.id===item.id && lengthReplayMatches(saved,marker);
        if (marker?.interruptedExecution?.initialHandoff===true && item.kind==="rollover") continue;
        if (replay || remaining==="unlimited" || remaining>1) pending.push({...item,id:item.id+"-rollover-"+id,repeatRemaining:replay?remaining:remaining==="unlimited"?"unlimited":remaining-1,status:"pending",submission:null,responseRetry:null,waitStartedAt:0});
      } else pending.push({...item,repeatRemaining:remaining,status:"pending",submission:null,responseRetry:null,waitStartedAt:0});
    }
    return {
      source: {...saved, rolloverId:"", rolloverLengthRecovery:null, queue:retained, pausedReason:"error", failureCode:"conversation-length-limit", queueStartAt:0,
        rolloverTransfer:{id,sourceScope:saved.scopeKey||marker?.scope||"",targetScope:newScope,movedCount:pending.length,retainedCount:retained.length,at:Date.now()}},
      target: {...saved, scopeKey:newScope, conversationId:"", savedPath:"", rolloverId:"", rolloverLengthRecovery:null, rolloverTransfer:null, pausedReason:"", failureCode:"", autoStopEnabled:saved.autoStopEnabled===true,
        queue:[{id:"rollover-"+id,text,kind:"rollover",repeatRemaining:1,status:"pending",submission:null},...pending]},
    };
  }

  // Timeout replays the unfinished logical repetition, unlike length-limit
  // transfer. Old receipts stay uncertain; fresh rows have fresh deadlines.
  function planTimeoutRollover(saved,id,newScope,marker) {
    if(saved.rolloverId!==id || saved.pausedReason!=="error" || !timeoutJournalMatches(saved,marker)) return null;
    const head=saved.queue[0],retained=[],pending=[];
    // A prepared snapshot has a timestamp even before Send is clicked.
    // Only a previous actual/ambiguous send belongs in the source archive.
    const preClick=head.status==="prepared" && head.submission?.prepared===true && !head.submission.acceptedUserKey;
    const old=!preClick&&head.submission?.submittedAt?head.submission:head.responseRetry?.previousSubmission||head.streamRecovery?.originalSubmission;
    if(old || ["sending","uncertain","awaiting-response"].includes(head.status))
      retained.push({...head,text:head.streamRecovery?.originalText||head.text,repeatRemaining:1,status:"uncertain",
        submission:old||null,responseRetry:null,streamRecovery:null,waitStartedAt:0});
    for(const item of saved.queue) {
      if(item.kind==="rollover") continue;
      pending.push({...item,id:item.id+"-timeout-"+id,text:item.streamRecovery?.originalText||item.text,
        repeatRemaining:normalizeRepeatRemaining(item.repeatRemaining),status:"pending",submission:null,
        responseRetry:null,streamRecovery:null,waitStartedAt:0,beforeSendReloadKey:""});
    }
    const text=marker.binding?.text||composeRolloverMessage(saved);
    const handoff=text?[{id:"rollover-"+id,text,kind:"rollover",repeatRemaining:1,status:"pending",submission:null,waitStartedAt:0}]:[];
    if(!handoff.length&&!pending.length) return null;
    return {
      source:{...saved,rolloverId:"",rolloverDraft:null,queue:retained,pausedReason:"error",failureCode:"response-timeout-rollover",queueStartAt:0,
        rolloverTransfer:{id,sourceScope:marker.scope,targetScope:newScope,movedCount:pending.length,retainedCount:retained.length,at:Date.now()}},
      target:{...saved,scopeKey:newScope,conversationId:"",savedPath:"",rolloverId:"",rolloverDraft:null,rolloverTransfer:null,pausedReason:"",failureCode:"",
        queue:[...handoff,...pending]},
    };
  }

  // Identical handoff-only draft settings are not an occupied queue.
  function compatibleRolloverDraft(target, source) {
    return Boolean(target && source && !target.queue?.length && !target.queueStartAt && !target.rolloverId && !target.rolloverDraft?.id
      && target.pausedReason!=="condition-met" && (target.autoStopEnabled!==true || source.autoStopEnabled===true)
      && (target.useCurrentModel!==true || source.useCurrentModel===true)
      && (!target.newConversationMessage || target.newConversationMessage === source.newConversationMessage));
  }

  // A native click can allocate a blank chat ID immediately. Never merge into
  // that ID; only return to the original verified project draft after an
  // observed click, and only while the target remains genuinely empty.
  function canRecoverBlankRolloverRoute(journal,path,clickedAt,now=Date.now()) {
    return Boolean(validRolloverJournal(journal) && journal.navigationIntent===true && !journal.fallbackAt
      && Number.isFinite(clickedAt) && clickedAt>=journal.createdAt && clickedAt<=now+60000
      && path!==journal.sourcePath && (journal.project==="standalone"?isStandaloneConversationPath(path):sameProject(projectFromConversationPath(path),journal.project)));
  }

  // Native Start new chat may carry the rejected prompt, not the handoff.
  // Discard only an exact copy whose original queue is still durably retained.
  function carriedRolloverDraftMatches(source,journal,path,draft,now=Date.now()) {
    if (!validRolloverJournal(journal) || journal.navigationIntent!==true
      || journal.createdAt>now+60000
      || !source || source.rolloverId!==journal.id || source.pausedReason!=="error"
      || source.failureCode!=="conversation-length-limit" || !String(source.newConversationMessage||"").trim()
      || !rolloverSourceHandoffAllowed(source,journal)) return false;
    if (path===journal.sourcePath || /\/c\/[A-Za-z0-9_-]{8,}(?:\/|$)/.test(path)
      || !(path==="/" || isVerifiedProjectDraft(path,journal.project) || sameProject(projectSegment(path),journal.project))) return false;
    const head=source.queue[0];
    const exact=value=>String(value||"").replace(/\r\n?/g,"\n").trim();
    return Boolean(head && ["uncertain","sending","awaiting-response","prepared"].includes(head.status)
      && exact(draft) && exact(draft)===exact(head.text));
  }

  function rolloverComposerHasAttachments() {
    const root=getComposerRoot();
    return Boolean(root && [...root.querySelectorAll("button")].some(button=>isVisible(button) && isAttachmentPreviewControl(button)));
  }

  async function recoverCarriedRolloverDraft() {
    const journal=state.rolloverJournal,scope=state.scopeKey,path=location.pathname;
    if (!journal?.id || !isDraftScope(scope) || scope!==getScopeKeyForLocation()
      || state.running || state.runPromise || state.scopeSwitching || state.queueStartEditing || state.rolloverRecovering
      || state.storageFault || state.scheduledSendActive || state.userStopped
      || state.queue.length || state.queueStartAt || state.rolloverDraft?.id || state.scheduleItems.length
      || !getComposerInput() || !normalizeText(getComposerText()) || getConversationTurns().length
      || hasBusyEvidence() || getActiveDictationControl() || getTranscriptionIndicator() || rolloverComposerHasAttachments()) return false;
    const clearKey=journal.id+":"+path;
    if (state.rolloverCarriedClearKey===clearKey) return false;
    state.rolloverRecovering=true;
    const locks=[];
    try {
      await state.pendingPersist;
      for (const key of [journal.scope,scope]) {
        const lease=await sendLeaseMessage({type:"CQS_QUEUE_LEASE_ACQUIRE",scopeKey:key});
        if (!lease?.ok || !lease.token || !Number.isFinite(lease.expiresAt) || lease.expiresAt<=Date.now()+1000) return false;
        locks.push({scopeKey:key,token:lease.token,expiresAt:lease.expiresAt});
      }
      const stored=await storageReadKey(rolloverJournalKey());
      const source=await storageGet(journal.scope),target=await storageGet(scope);
      if (stored?.id!==journal.id || !compatibleRolloverDraft(target,source)
        || state.rolloverJournal?.id!==journal.id || state.scopeKey!==scope || getScopeKeyForLocation()!==scope || location.pathname!==path
        || state.storageFault || state.userStopped || state.queue.length || state.scheduleItems.length
        || !getComposerInput() || getConversationTurns().length || hasBusyEvidence() || getActiveDictationControl()
        || getTranscriptionIndicator() || rolloverComposerHasAttachments() || locks.some(lock=>lock.expiresAt<=Date.now()+1000)
        || !carriedRolloverDraftMatches(source,stored,path,getComposerText())) return false;
      state.rolloverCarriedClearKey=clearKey;
      clearComposerText();
      state.rolloverBlock="";
      return true;
    } finally {
      for (const {scopeKey,token} of locks) await sendLeaseMessage({type:"CQS_QUEUE_LEASE_RELEASE",scopeKey,token});
      state.rolloverRecovering=false;
      renderUi();
    }
  }

  const rolloverInputState = new WeakMap();
  function autoStopEditBlock(value=state, now=Date.now()) {
    if(!value.initialized || !value.scopeKey) return "Queue is loading.";
    if(value.storageFault) return "Extension storage is unavailable.";
    if(value.scopeSwitching || value.leaseTransferInFlight) return "Conversation is switching.";
    if(value.autoStopSaving || value.queueStartEditing) return "Saving settings.";
    if(value.rolloverId || value.rolloverJournal?.id || value.rolloverRecovering
      || value.reloadRecoveryCandidate?.scope===value.scopeKey)
      return "A conversation transfer is being committed or awaits recovery.";
    // A staged/accepted handoff in the target is ordinary active work.
    // Toggling the preference never changes its queued text or receipt.
    if(value.scheduledSendActive) return "A one-time scheduled send is active.";
    if(value.running) {
      if(value.abort || value.userStopped || value.leaseInterrupted || value.activeRunScope!==value.scopeKey
        || value.leaseScope!==value.scopeKey || !value.leaseToken || !(value.leaseExpiresAt>now))
        return "Waiting for the current queue lock or stop to settle.";
      return "";
    }
    return value.runPromise ? "Queue is starting or finishing." : "";
  }

  function autoStopEditable(value=state) {
    return !autoStopEditBlock(value);
  }

  function renderAutoStopSettings(manager) {
    const input=manager.querySelector("[data-cqs-auto-stop-enabled]");
    if (!input) return;
    renderManagerTabs(manager);
    const enabled=state.autoStopEnabled===true;
    const blocker=autoStopEditBlock() || (getScopeKeyForLocation()!==state.scopeKey?"Conversation is switching.":"");
    setTextIfChanged(input,enabled?"Disable Auto Stop":"Enable Auto Stop");
    input.setAttribute("aria-pressed",String(enabled));
    input.disabled=Boolean(blocker);
    input.title=blocker || (enabled?"Disable automatic stopping":"Enable automatic stopping");
    const instruction=manager.querySelector("[data-cqs-auto-stop-instruction]");
    if(instruction.value!==autoStopInstruction()) instruction.value=autoStopInstruction();
    const status=state.pausedReason==="condition-met"?"Condition met — queue stopped. Resume from the Queue tab."
      : state.autoStopEnabled?"Enabled — waiting for [CHATQUEUE:DONE]. The instruction is added to the next automatic new chat; no prompt is sent now.":"Disabled — regular queue behavior.";
    setTextIfChanged(manager.querySelector("[data-cqs-auto-stop-status]"),status+(blocker?" "+blocker:""));
  }

  // Use the same conversation lease as queue execution. The live preference
  // is independent of a frozen handoff; never change its text or receipt.
  async function changeAutoStopSetting(enabled,resume=false) {
    if(!autoStopEditable() || getScopeKeyForLocation()!==state.scopeKey || (resume&&state.running)) {renderUi();return;}
    const scope=state.scopeKey;
    // Like repeat edits, update the active owner's snapshot without stopping
    // or replacing the in-flight queue. Capture the snapshot synchronously.
    if(state.running) {
      state.autoStopSaving=true;
      state.autoStopEnabled=enabled===true;
      const save=storageSet(state,scope);
      renderUi();
      try {
        if(await save) showToast("Auto Stop settings saved.");
        else showToast("Auto Stop settings could not be saved. Check the queue lock before retrying.");
      } finally {
        state.autoStopSaving=false;
        renderUi();
      }
      return;
    }
    state.queueStartEditing=true;
    state.autoRunArmed=false;
    renderUi();
    let acquired=false;
    try {
      await state.pendingPersist;
      if(state.storageFault||state.scopeKey!==scope||getScopeKeyForLocation()!==scope) return;
      const lease=await acquireQueueLease(scope);
      if(!lease.ok) {showToast(leaseFailureMessage(lease),{duration:8000});return;}
      acquired=true;
      const saved=await storageGet(scope);
      if(!saved||state.storageFault||state.scopeKey!==scope||getScopeKeyForLocation()!==scope) return;
      applySavedQueueState(saved);
      if(state.rolloverId||state.rolloverJournal?.id||state.rolloverRecovering||state.reloadRecoveryCandidate?.scope===scope) return;
      if(resume) {
        if(state.pausedReason!=="condition-met"||state.queue.some(item=>item.status==="uncertain")) return;
        state.pausedReason="";
        state.lastError="";
        state.lastFailureCode="";
        state.userStopped=false;
      } else state.autoStopEnabled=enabled===true;
      const result=await sendLeaseMessage({type:"CQS_QUEUE_LEASE_SAVE",scopeKey:scope,token:state.leaseToken,snapshot:serializeQueueState(state,scope)});
      if(!result.ok) {applySavedQueueState(saved);showToast("Auto Stop settings were not saved.");return;}
      showToast(resume?"Queue resumed.":"Auto Stop settings saved.");
    } finally {
      if(acquired) await releaseQueueLease(scope);
      state.queueStartEditing=false;
      markManagerDirty();
      renderUi();
      requestAutoRun();
    }
  }

  function renderStartEditState(manager) {
    const input=manager.querySelector("[data-cqs-rollover-message]");if(!input)return;
    const saved=rolloverInputState.get(input)?.saved??"";
    setTextIfChanged(manager.querySelector("[data-cqs-start-edit-state]"),(input.readOnly?"Preserved":input.value!==saved?"Unsaved changes":"Saved")+" · "+input.value.length.toLocaleString()+" / 20,000 characters");
  }

  function renderRolloverSettings(manager) {
    const input = manager.querySelector("[data-cqs-rollover-message]");
    if (!input) return;
    const recovery=!state.queue.length&&state.reloadRecoveryCandidate?.scope===state.scopeKey?state.reloadRecoveryCandidate:null;
    const displayed=recovery?.newConversationMessage??state.newConversationMessage;
    const prior = rolloverInputState.get(input);
    if (!prior || prior.scope !== state.scopeKey || (!input.matches(":focus") && prior.saved !== displayed)) {
      input.value = displayed;
      rolloverInputState.set(input, {scope:state.scopeKey,saved:displayed});
    }
    input.readOnly=Boolean(recovery);
    renderStartEditState(manager);
    input.disabled = state.storageFault || Boolean(state.rolloverId || state.rolloverDraft?.id) || state.rolloverRecovering || state.queueStartEditing || state.scopeSwitching || getScopeKeyForLocation()!==state.scopeKey;
    manager.querySelector("[data-cqs-action='save-rollover-message']").disabled = input.disabled || Boolean(recovery);
    const cancel = manager.querySelector("[data-cqs-action='cancel-rollover']");
    cancel.hidden = !state.rolloverId;
    cancel.disabled = state.running || state.rolloverRecovering || state.storageFault;
    setTextIfChanged(manager.querySelector("[data-cqs-rollover-status]"), recovery ? "Saved Start message preserved (read-only until recovery)." : (state.rolloverId || state.rolloverJournal?.id)
      ? "Original queue preserved; Recover queue opens the verified project. Original chat returns to the source." + (state.rolloverBlock ? " [" + state.rolloverBlock + "]" : "")
      : state.newConversationMessage ? "Enabled for this queue; only conversation length errors trigger continuation."+(state.autoStopEnabled?" Auto Stop instruction will be appended automatically.":"") : "Disabled. Save a handoff message to enable.");
  }

  async function changeRolloverSettings(action, manager) {
    if(!state.queue.length&&state.reloadRecoveryCandidate?.scope===state.scopeKey) {showToast("Recover the preserved queue before changing its Start message.");return;}
    if (!manager || state.storageFault || state.scopeSwitching || state.rolloverRecovering || getScopeKeyForLocation() !== state.scopeKey) return;
    const scope = state.scopeKey;
    const input=manager.querySelector("[data-cqs-rollover-message]");
    const inputOwner=rolloverInputState.get(input);
    if(!inputOwner || inputOwner.scope!==scope || inputOwner.saved!==state.newConversationMessage || input.readOnly) {
      renderUi();showToast("Start message editor changed conversation. Review the saved text and save again.");return;
    }
    const message = input.value.trim().slice(0,20000);
    if (state.queueStartEditing || state.scheduledSendActive) return;
    if (state.running) {
      if (action === "cancel-rollover" || state.rolloverId || state.rolloverDraft?.id || !state.leaseToken || state.activeRunScope !== scope) return;
      state.newConversationMessage = message;
      if (await storageSet(state,scope)) showToast("Continuation settings saved.");
      renderUi();
      return;
    }
    if (state.runPromise) return;
    state.queueStartEditing=true;
    state.autoRunArmed=false;
    let acquired=false;
    try {
      await state.pendingPersist;
      if (state.storageFault || getScopeKeyForLocation()!==scope) return;
      const lease=await acquireQueueLease(scope);
      if (!lease.ok) { showToast(leaseFailureMessage(lease),{duration:8000}); return; }
      acquired=true;
      const saved=await storageGet(scope);
      if (!saved || getScopeKeyForLocation()!==scope || state.scopeKey!==scope || (saved.scopeKey&&saved.scopeKey!==scope)) return;
      if(action!=="cancel-rollover" && String(saved.newConversationMessage||"")!==inputOwner.saved) {applySavedQueueState(saved);showToast("Saved Start message changed; review before saving.");return;}
      applySavedQueueState(saved);
      if (action === "cancel-rollover") {
        if (!state.rolloverId) return;
        state.rolloverId="";
        state.pausedReason="error";
        state.rolloverJournal=null;
        // Invalidate source marker before removing the tab journal.
        if (!(await storageSet(state,scope))) return;
        if (state.tabId>=0) await storageRemoveKey(rolloverJournalKey());
      } else {
        if (state.rolloverId || state.rolloverDraft?.id) return;
        state.newConversationMessage=message;
        if (!(await storageSet(state,scope))) return;
      }
      showToast("Continuation settings saved.");
    } finally {
      if (acquired) await releaseQueueLease(scope);
      state.queueStartEditing=false;
      markManagerDirty();
      renderUi();
      requestAutoRun();
    }
  }

  function blockRollover(reason) {
    if (state.rolloverBlock !== reason) {
      state.rolloverBlock = reason;
      captureQueueDiagnostic("rollover-blocked","rollover-blocked","rollover");
      console.info("[CQS] rollover blocked: " + reason);
    }
    return false;
  }

  async function prepareConversationRollover(scope,hardTimeout=false) {
    const timeout=hardTimeout?timeoutRolloverReceipt(state,scope,location.pathname):null;
    if(hardTimeout&&!timeout) return blockRollover("source-state-changed");
    const project = projectFromConversationPath(location.pathname) || (state.standaloneRolloverConfirmed&&isStandaloneConversationPath(location.pathname)?"standalone":"");
    if (!timeout && !findConversationLimitNotice()) return blockRollover("notice-missing");
    if (!project) return blockRollover("source-project-unverified");
    if (state.tabId < 0) return blockRollover("tab-unavailable");
    if (state.pausedReason==="condition-met") return false;
    if (!timeout && !state.newConversationMessage.trim()) return blockRollover("handoff-missing");
    if (!hasUntransferredRolloverWork(state)) return blockRollover(state.rolloverTransfer?.id?"already-transferred":"no-pending-queue");
    if (state.abort || state.userStopped || state.storageFault || getScopeKeyForLocation() !== scope) return blockRollover("source-state-changed");
    if (state.rolloverId || state.rolloverJournal?.id) return blockRollover("transfer-already-pending");
    const execution=!timeout&&state.queue.some(item=>item.kind==="rollover")?interruptedExecutionReceipt(state):null;
    const lengthCandidate=!timeout&&!execution?lengthReplayReceipt(state,scope,location.pathname):null;
    const verifyLength=proof=>Boolean(proof && findConversationLimitNotice()?.node?.closest("aside[role='alert']")
      && isConversationViewCurrent() && getLatestConversationRole()==="user" && !getLatestAssistantTurn()
      && !rolloverSourceBusy(findConversationLimitNotice()) && !normalizeText(getComposerText())
      && acceptedSubmissionKey(state.queue[0])===proof.userKey);
    const lengthRecovery=verifyLength(lengthCandidate)?lengthCandidate:null;
    const executionStillVerified=()=>{
      if(timeout) return timeoutJournalMatches(state,{scope,sourcePath:location.pathname,timeoutRecovery:timeout});
      if(lengthRecovery) return verifyLength(lengthRecovery)&&lengthReplayMatches(state,{scope,sourcePath:location.pathname,lengthRecovery});
      if(!state.queue.some(item=>item.kind==="rollover")&&!execution) return true;
      if(!execution) return false;
      const notice=findConversationLimitNotice();
      return interruptedExecutionSourceVerified(state,execution,scope,location.pathname,{
        currentView:isConversationViewCurrent(),liveKey:acceptedSubmissionKey(state.queue[0]),
        nativeLengthAlert:Boolean(notice?.node?.closest("aside[role='alert']")),
        busy:rolloverSourceBusy(notice),draft:Boolean(normalizeText(getComposerText())),
        latestAssistant:Boolean(getLatestAssistantTurn())
      });
    };
    if (!executionStillVerified()) return blockRollover(execution?"execution-source-unverified":"handoff-already-pending");
    if (!timeout && rolloverSourceBusy(findConversationLimitNotice())) return blockRollover("source-busy");
    if (!timeout && normalizeText(getComposerText())) return blockRollover("source-draft");
    state.rolloverBlock = "";
    state.rolloverNavigationAt=0;
    state.rolloverNavigationAttempts=0;
    const id = uid();
    if(project!=="standalone") state.standaloneRolloverConfirmed=false;
    // A stale same-tab journal must not be overwritten by a new task.
    const prior=await storageReadKey(rolloverJournalKey());
    if(state.storageFault || state.scopeKey!==scope || getScopeKeyForLocation()!==scope || state.abort || state.userStopped || state.rolloverId || state.rolloverJournal?.id) return false;
    const currentNotice=findConversationLimitNotice();
    if((!timeout && (!currentNotice || rolloverSourceBusy(currentNotice) || normalizeText(getComposerText()))) || !executionStillVerified()) return blockRollover("source-state-changed");
    if(prior?.id) return blockRollover("transfer-already-pending");
    const journal = {id, scope, project, sourcePath:location.pathname, createdAt:Date.now(), navigationIntent:true, cleanProjectRoute:true, binding:makeRolloverBinding(state,scope), ...(timeout?{timeoutRecovery:timeout}:{}), ...(lengthRecovery?{lengthRecovery}:{}), ...(execution?{interruptedExecution:execution}:{}), ...(project==="standalone"?{standaloneConfirmed:true}:{})};
    state.rolloverId = id;
    state.rolloverLengthRecovery=lengthRecovery?{transactionId:id,proof:lengthRecovery}:null;
    if (!(await storageSet(state,scope))) return false;
    const persisted=await storageGet(scope);
    if(!persisted || persisted.scopeKey!==scope || persisted.rolloverId!==id || !rolloverBindingMatches(persisted,journal) || !rolloverSourceHandoffAllowed(persisted,journal)
      || state.scopeKey!==scope || getScopeKeyForLocation()!==scope || state.storageFault || state.abort) {
      state.rolloverId="";state.rolloverLengthRecovery=null;await storageSet(state,scope);return blockRollover("source-plan-invalid");
    }
    if (!(await storageWriteKey(rolloverJournalKey(),journal))) return false;
    state.rolloverJournal = journal;
    return true;
  }

  async function retryConversationRollover(manual=false) {
    if (state.running || state.runPromise || state.queueStartEditing || state.scheduledSendActive || state.rolloverRecovering
      || state.storageFault || !state.queue.length || !state.newConversationMessage.trim()) {
      showToast("Set a continuation message and stop the current run before retrying.");
      return;
    }
    const scope=state.scopeKey;
    if (!scope || getScopeKeyForLocation()!==scope) return;
    state.queueStartEditing=true;
    let acquired=false, prepared=false;
    try {
      await state.pendingPersist;
      if (state.storageFault || getScopeKeyForLocation()!==scope) return;
      const lease=await acquireQueueLease(scope);
      if (!lease.ok) {if(manual)showToast(leaseFailureMessage(lease),{duration:8000});return;}
      acquired=true;
      const saved=await storageGet(scope);
      if (!saved || getScopeKeyForLocation()!==scope || !findConversationLimitNotice()) return;
      applySavedQueueState(saved);
      if(!hasUntransferredRolloverWork(state) || state.pausedReason==="condition-met" || (!manual && (state.userStopped || state.pausedReason==="stopped" || queueStartPending()))) return;
      state.pausedReason="error";
      state.lastFailureCode="conversation-length-limit";
      if (!projectFromConversationPath(location.pathname)&&isStandaloneConversationPath(location.pathname)&&!state.standaloneRolloverConfirmed) {
        if (!manual) {blockRollover("source-project-unverified");return;}
        const path=location.pathname;
        if (!window.confirm("Project membership cannot be verified from this URL. Continue ONLY if this is a regular chat outside any project. The new chat will open at ChatGPT home, with your saved Start new conversation message and remaining queue. If this chat belongs to a project, cancel and reopen its project-specific conversation link.")) return;
        if (getScopeKeyForLocation()!==scope||location.pathname!==path||state.storageFault||!findConversationLimitNotice()||state.leaseExpiresAt<=Date.now()) return;
        state.standaloneRolloverConfirmed=true;
      }
      // An explicit Retry is allowed to resume a previously stopped queue;
      // the automatic recovery path must never override that decision.
      if(manual) state.userStopped=false;
      if(reconcileLengthLimitedHead()) {
        const result=await sendLeaseMessage({type:"CQS_QUEUE_LEASE_SAVE",scopeKey:scope,token:state.leaseToken,snapshot:serializeQueueState(state,scope)});
        if(!result.ok) {applySavedQueueState(saved);showToast("Auto Stop could not be saved; queue preserved.");return;}
        showToast("Auto Stop: task complete. Remaining queue preserved.");
        return;
      }
      if(!hasUntransferredRolloverWork(state)) {
        if(!(await storageSet(state,scope))) applySavedQueueState(saved);
        return;
      }
      prepared=await prepareConversationRollover(scope);
      if (!prepared && manual) showToast("Continuation blocked ["+(state.rolloverBlock||"state-changed")+"]. Queue preserved.",{duration:8000});
    } finally {
      if (acquired) await releaseQueueLease(scope);
      state.queueStartEditing=false;
      renderUi();
      if (prepared && !state.storageFault) navigateConversationRollover();
    }
  }

  async function retryTimeoutRollover() {
    const scope=state.scopeKey,path=location.pathname;
    if(state.running || state.runPromise || state.queueStartEditing || state.userStopped || state.storageFault
      || state.rolloverId || state.rolloverJournal?.id || !timeoutRolloverReceipt(state,scope,path)) return;
    state.queueStartEditing=true;
    let acquired=false,prepared=false;
    try {
      await state.pendingPersist;
      if(state.userStopped || state.storageFault || getScopeKeyForLocation()!==scope) return;
      const lease=await acquireQueueLease(scope);
      if(!lease.ok) return;
      acquired=true;
      const saved=await storageGet(scope);
      if(!saved || getScopeKeyForLocation()!==scope || location.pathname!==path || state.userStopped) return;
      applySavedQueueState(saved);
      if(!timeoutRolloverReceipt(state,scope,path)) return;
      state.pausedReason="error";state.lastFailureCode="response-timeout-rollover";
      prepared=await prepareConversationRollover(scope,true);
    } finally {
      if(acquired) await releaseQueueLease(scope);
      state.queueStartEditing=false;renderUi();
      if(prepared&&!state.storageFault) navigateConversationRollover();
    }
  }

  function rolloverSourceBusy(notice) {
    // A native terminal length alert can coexist with stale work markers.
    // A real Stop, streaming or dictation signal still blocks navigation.
    if (getNativeStopButton() || getStreamingIndicator() || getActiveDictationControl() || getTranscriptionIndicator()) return true;
    return Boolean(hasBusyEvidence() && !(notice?.button && notice.node?.closest("aside[role='alert']")));
  }

  function navigateConversationRollover() {
    const journal=state.rolloverJournal;
    if (!journal?.id || journal.id!==state.rolloverId || location.pathname!==journal.sourcePath) return;
    // Never click native New chat or request a new browser tab.
    return navigateCleanRollover(journal);
  }

  async function navigateCleanRollover(journal) {
    if (state.rolloverRecovering || state.storageFault || state.running || state.userStopped || state.abort
      || state.scopeSwitching || state.scheduledSendActive || state.rolloverJournal?.id!==journal.id) return;
    state.rolloverRecovering=true;
    state.rolloverNavigationAt=Date.now();
    try {
      await state.pendingPersist;
      const stored=await storageReadKey(rolloverJournalKey());
      const source=await storageGet(journal.scope), target=await storageGet("draft-tab:"+state.tabId);
      if (!validRolloverJournal(stored) || stored.id!==journal.id || !planRollover(source||{},journal.id,"draft-tab:"+state.tabId,stored))
        return blockRollover("source-plan-invalid");
      const notice=findConversationLimitNotice();
      const sourceCurrent=()=>!state.storageFault && !state.userStopped && !state.abort && !state.running
        && !state.scopeSwitching && !state.scheduledSendActive && state.rolloverJournal?.id===journal.id
        && state.scopeKey===journal.scope && getScopeKeyForLocation()===journal.scope && location.pathname===journal.sourcePath;
      if (!sourceCurrent() || state.rolloverId!==journal.id) return blockRollover("source-state-changed");
      // Rate limit persisted across reloads if the browser returns to source.
      if(stored.sameTabNavigationAt>0 && Date.now()-stored.sameTabNavigationAt<15000) return false;
      // The validated journal and saved source contain the entire unsent
      // command. Remove only the exact extension-owned pre-click draft,
      // never an edited/manual draft or one with attachments.
      const head=state.queue[0],savedHead=source.queue?.[0];
      if(journal.timeoutRecovery && head?.id===savedHead?.id && head?.id===journal.timeoutRecovery.id
        && savedHead?.status==="prepared" && savedHead.submission?.prepared===true && !savedHead.submission.acceptedUserKey
        && head?.submission?.prepared===true && !head.submission.acceptedUserKey
        && savedHead.text===head.text && savedHead.submission.userKeyBefore===head.submission.userKeyBefore
        && savedHead.submission.assistantSignatureBefore===head.submission.assistantSignatureBefore
        && ownsPreparedComposer(head) && !manualPasteBlocksComposer()
        && !rolloverComposerHasAttachments() && !getActiveDictationControl() && !getTranscriptionIndicator()) {
        clearComposerIfMatches(head.text);
        captureQueueDiagnostic("timeout-owned-draft-cleared","response-timeout-rollover","before-send");
      }
      // Timeout may leave the old generating response behind, but never
      // discard manually edited text, attachments or dictation.
      const composerSafe=()=>!normalizeText(getComposerText()) && !manualPasteBlocksComposer()
        && !rolloverComposerHasAttachments() && !getActiveDictationControl() && !getTranscriptionIndicator();
      if(!composerSafe()) return blockRollover("source-draft");
      if(!journal.timeoutRecovery && rolloverSourceBusy(notice)) return blockRollover("source-busy");
      if(!compatibleRolloverDraft(target,source)) {
        const result=await sendExtensionMessage({type:"CQS_ROLLOVER_ARCHIVE_DRAFT",id:journal.id});
        if(!result?.ok || !sourceCurrent() || !compatibleRolloverDraft(await storageGet("draft-tab:"+state.tabId),source))
          return blockRollover(result?.reason||"target-draft-occupied");
        captureQueueDiagnostic("occupied-draft-archived","rollover-draft-isolated","rollover");
      }
      if(!sourceCurrent() || !composerSafe() || (!journal.timeoutRecovery && rolloverSourceBusy(findConversationLimitNotice())))
        return blockRollover("source-state-changed");
      const next={...stored,cleanProjectRoute:true,fallbackAt:Date.now(),sameTabNavigationAt:Date.now()};
      const destination=rolloverProjectPath(next);
      if(!destination) return blockRollover("target-project-unverified");
      if (!(await storageWriteKey(rolloverJournalKey(),next))) return;
      state.rolloverJournal=next;
      if(!sourceCurrent() || state.rolloverId!==journal.id || !composerSafe() || (!journal.timeoutRecovery && rolloverSourceBusy(findConversationLimitNotice())))
        return blockRollover("source-state-changed");
      state.rolloverNavigationAt=Date.now();
      state.rolloverNavigationAttempts++;
      state.rolloverBlock="";
      location.assign(destination);
    } finally {state.rolloverRecovering=false;renderUi();}
  }

  async function recoverConversationRollover(targetScope) {
    const journal = state.rolloverJournal;
    if (!journal?.id || state.rolloverRecovering || state.storageFault || state.userStopped || state.abort || !(firefoxApi||chromeApi)?.storage?.local) return false;
    if (!validRolloverJournal(journal)) return blockRollover("invalid-transfer-journal");
    // Hidden/discarded tabs may resume hours later. The durable source
    // transaction and exact project, checked under locks, establish validity.
    if (journal.createdAt>Date.now()+60000) return blockRollover("invalid-transfer-journal");
    if (!isDraftScope(targetScope) || targetScope !== getScopeKeyForLocation()) return false;
    if (!isVerifiedProjectDraft(location.pathname,journal.project)
      || !validRolloverJournal(journal)) return blockRollover("target-project-unverified");
    if (!getComposerInput()) return blockRollover("target-composer-missing");
    if (normalizeText(getComposerText()) || hasBusyEvidence() || getConversationTurns().length
      || rolloverComposerHasAttachments() || getActiveDictationControl() || getTranscriptionIndicator()) return blockRollover("target-not-empty");
    state.rolloverRecovering = true;
    const locks = [];
    try {
      for (const scope of [journal.scope,targetScope]) {
        const lease = await sendLeaseMessage({type:"CQS_QUEUE_LEASE_ACQUIRE",scopeKey:scope});
        if (!lease?.ok || !lease.token || !Number.isFinite(lease.expiresAt) || lease.expiresAt<=Date.now()) return blockRollover("transfer-lock-unavailable");
        locks.push({scopeKey:scope,token:lease.token,expiresAt:lease.expiresAt});
      }
      const saved = await storageGet(journal.scope), target = await storageGet(targetScope);
      const stored=await storageReadKey(rolloverJournalKey());
      if (stored?.id!==journal.id || !saved || !compatibleRolloverDraft(target,saved)
        || targetScope!==getScopeKeyForLocation() || !isVerifiedProjectDraft(location.pathname,journal.project)
        || state.userStopped || state.abort || state.storageFault || normalizeText(getComposerText()) || getConversationTurns().length || hasBusyEvidence()
        || rolloverComposerHasAttachments() || getActiveDictationControl() || getTranscriptionIndicator()) return blockRollover("target-state-changed");
      const plan = planRollover(saved,journal.id,targetScope,stored);
      if (!plan || (journal.project==="standalone"&&saved.standaloneRolloverConfirmed!==true)) return blockRollover("source-plan-invalid");
      if (locks.some(lock=>lock.expiresAt<=Date.now()+1000)) return blockRollover("transfer-lock-expiring");
      plan.target.standaloneRolloverConfirmed=journal.project==="standalone"&&journal.standaloneConfirmed===true;
      plan.target.savedPath=location.pathname;
      plan.target.rolloverDraft=plan.target.queue[0]?.kind==="rollover"?{...journal,createdAt:Date.now(),acceptedUserKey:""}:null;
      // One extension-storage write: transfer plus source update plus journal
      // completion. No website storage, network or duplicate active queue.
      await (firefoxApi||chromeApi).storage.local.set({
        [getScopedStorageKey(journal.scope)]:plan.source,
        [getScopedStorageKey(targetScope)]:plan.target,
        [rolloverJournalKey()]:null,
      });
      state.rolloverJournal=null;
      state.rolloverBlock="";
      if (state.scopeKey===targetScope) {
        applySavedQueueState(plan.target);
        resetResponseMonitor({keepBusy:true});
        markManagerDirty();
        renderUi();
      }
      return true;
    } catch (_) {
      storageFailure();
      return false;
    } finally {
      for (const {scopeKey,token} of locks) await sendLeaseMessage({type:"CQS_QUEUE_LEASE_RELEASE",scopeKey,token});
      state.rolloverRecovering=false;
    }
  }

  function rolloverDraftMatchesConversation(marker) {
    if (!validRolloverJournal(marker) || !/^user:(?:id|virtual):/.test(marker.acceptedUserKey || "")
      || !(marker.project==="standalone"?isStandaloneConversationPath(location.pathname):sameProject(projectFromConversationPath(location.pathname),marker.project))) return false;
    const users=getConversationTurns().filter(turn=>turn.role==="user");
    return users.length===1 && getTurnIdentity(users[0].node,"user")===marker.acceptedUserKey;
  }

  // Match the exact one-shot handoff to its own durable marker.
  function markVerifiedHandoff(value,item,acceptedKey) {
    if(item?.kind!=="rollover" || !value.rolloverDraft?.id || item.id!=="rollover-"+value.rolloverDraft.id
      || !/^user:(?:id|virtual):/.test(acceptedKey||"")) return false;
    const prior=value.rolloverDraft.acceptedUserKey;
    if(prior && prior!==acceptedKey) return false;
    value.rolloverDraft={...value.rolloverDraft,acceptedUserKey:acceptedKey};
    return true;
  }

  // Called only after the existing response waiter positively completes
  // this exact queue row. Retire its marker before persisting the next row,
  // even if the acceptance marker was never populated during DOM mounting.
  function retireCompletedHandoff(value,item,outcome,currentScope) {
    if(!outcome?.submitted || !outcome.completed || item?.kind!=="rollover"
      || !value.rolloverDraft?.id || item.id!=="rollover-"+value.rolloverDraft.id
      || value.queue[0]!==item || value.scopeKey!==currentScope
      || !isConversationScope(currentScope)) return false;
    value.rolloverDraft=null;
    return true;
  }

  function rememberRolloverAcceptance(item) {
    const accepted=acceptedSubmissionKey(item);
    if (accepted) {
      item.submission.acceptedUserKey=accepted;
      markVerifiedHandoff(state,item,accepted);
    }
    if (item?.kind!=="rollover" || !state.rolloverDraft?.id) return;
    const user=getLatestUserTurn();
    const key=getTurnIdentity(user,"user");
    if (!user || !/^user:(?:id|virtual):/.test(key) || key===item.submission?.userKeyBefore) return;
    if (acceptedPromptTextMatches(user,item.text)) markVerifiedHandoff(state,item,key);
  }

  // Full document reload may skip the SPA draft-to-conversation observer.
  // Only adopt after positive identity of the accepted handoff; otherwise
  // the original same-tab project draft remains recoverable, never replayed.
  function reloadRecoveryFirstPrompt(marker,head,path,scope) {
    if(!validRolloverJournal(marker) || path===marker.sourcePath || scope===marker.scope
      || !isConversationScope(scope) || scope!=="conversation:"+getConversationId(path)
      || !(marker.project==="standalone"?isStandaloneConversationPath(path):sameProject(projectFromConversationPath(path),marker.project))
      || head?.kind!=="rollover" || head.id!=="rollover-"+marker.id
      || !String(head.text||"").trim() || normalizeText(getComposerText())) return null;
    const users=getConversationTurns().filter(turn=>turn.role==="user");
    if(users.length!==1) return null;
    const user=users[0].node,key=getTurnIdentity(user,"user");
    if(!/^user:(?:id|virtual):/.test(key)) return null;
    const storedKey=head.submission?.acceptedUserKey||marker.acceptedUserKey||"";
    if(storedKey && storedKey!==key) return null;
    return {user,key,exact:acceptedPromptTextMatches(user,head.text)||Boolean(storedKey&&storedKey===key)};
  }

  function reloadRecoveryPlan(source,marker,scope,path,fromJournal) {
    if(!source || !Array.isArray(source.queue) || !source.queue.length || !validRolloverJournal(marker)) return null;
    if(fromJournal) {
      if(source.scopeKey!==marker.scope || source.rolloverId!==marker.id || source.failureCode!=="conversation-length-limit"
        || (marker.project==="standalone" && source.standaloneRolloverConfirmed!==true)) return null;
      return planRollover(source,marker.id,scope,marker);
    }
    if(source.rolloverDraft?.id!==marker.id || source.queue[0]?.kind!=="rollover" || source.queue[0].id!=="rollover-"+marker.id
      || !rolloverTargetPromptMatches(source,marker,source.queue[0])) return null;
    return {source:null,target:{...source,queue:source.queue.map(row=>({...row,submission:row.submission?{...row.submission}:null}))}};
  }

  // Display-only projection of durable data, never an active sender queue.
  function makeRecoveryPreview(target,scope,fromJournal) {
    return {scope,count:target.queue.length,fromJournal,rows:target.queue.map(row=>({text:String(row.text||""),kind:row.kind||"",repeatRemaining:row.kind==="rollover"?1:normalizeRepeatRemaining(row.repeatRemaining)})),newConversationMessage:String(target.newConversationMessage||""),autoStopEnabled:target.autoStopEnabled===true};
  }

  async function recoverRolloverDraftAfterReload(manual=false) {
    if (!state.initialized || state.storageFault || state.scopeSwitching || state.running || state.runPromise || state.rolloverRecovering || state.queueStartEditing || state.scheduledSendActive
      || state.queue.length || state.queueStartAt || state.rolloverTransfer?.id || !isConversationScope(state.scopeKey)
      || state.scopeKey!==getScopeKeyForLocation() || state.tabId<0 || !(firefoxApi||chromeApi)?.storage?.local || (!manual&&Date.now()<state.rolloverDraftCheckAt)) return false;
    state.rolloverDraftCheckAt=Date.now()+5000;
    state.rolloverRecovering=true;
    const scope=state.scopeKey,path=location.pathname,draftScope="draft-tab:"+state.tabId;
    const locks=[];
    const unchanged=()=>state.scopeKey===scope&&getScopeKeyForLocation()===scope&&location.pathname===path&&!state.queue.length&&!state.queueStartAt&&!state.storageFault&&!state.userStopped;
    try {
      await state.pendingPersist;
      const storedJournal=await storageReadKey(rolloverJournalKey());
      const draft=await storageGet(draftScope);
      const fromJournal=Boolean(validRolloverJournal(storedJournal));
      const marker=fromJournal?storedJournal:draft?.rolloverDraft;
      if(!validRolloverJournal(marker)||!unchanged()) {
        state.reloadRecoveryCandidate=null;state.reloadRecoveryStage="no-same-tab-record";return false;
      }
      const sourceScope=fromJournal?marker.scope:draftScope;
      // Do not choose between two unfinished transfers automatically.
      if(fromJournal&&draft?.queue?.length) {state.reloadRecoveryStage="multiple-records";return false;}
      const source=fromJournal?await storageGet(sourceScope):draft;
      const initial=reloadRecoveryPlan(source,marker,scope,path,fromJournal);
      if(!initial||!unchanged()) {state.reloadRecoveryStage="source-plan-invalid";return false;}
      let evidence=reloadRecoveryFirstPrompt(marker,initial.target.queue[0],path,scope);
      if(evidence && !acceptedPromptTextMatches(evidence.user,initial.target.queue[0].text)) {
        await verifyOriginalPrompt(evidence.user,initial.target.queue[0].text,true,manual);
        if(!unchanged()) return false;
        evidence=reloadRecoveryFirstPrompt(marker,initial.target.queue[0],path,scope);
      }
      // A different first prompt with no matching acceptance receipt is not
      // a recovery candidate. Do not block Add Queue in an unrelated chat.
      if(!evidence || (!manual && !evidence.exact && !acceptedPromptTextMatches(evidence.user,initial.target.queue[0].text))) {
        if(state.reloadRecoveryCandidate?.scope===scope) {state.reloadRecoveryCandidate=null;markManagerDirty();}
        state.reloadRecoveryStage="accepted-turn-not-verified";return false;
      }
      const candidate=makeRecoveryPreview(initial.target,scope,fromJournal);
      if(JSON.stringify(state.reloadRecoveryCandidate)!==JSON.stringify(candidate)) {state.reloadRecoveryCandidate=candidate;markManagerDirty();}
      state.reloadRecoveryStage="candidate-found";
      if(!manual&&(fromJournal||!acceptedPromptTextMatches(evidence.user,initial.target.queue[0].text))) {state.reloadRecoveryStage="confirmation-required";return false;}
      if(manual&&!window.confirm(evidence.exact
        ?"Recover the preserved queue into THIS conversation? The first message is verified and will not be resent."
        :"The first message DOES NOT MATCH the saved Start message. Recover the queue and settings into this conversation WITHOUT resuming? Check the task and send the correct Start message manually before Retry. No message will be sent automatically.")) return false;
      for(const key of [sourceScope,scope]) {
        const lease=await sendLeaseMessage({type:"CQS_QUEUE_LEASE_ACQUIRE",scopeKey:key});
        if(!lease?.ok||!lease.token||!Number.isFinite(lease.expiresAt)||lease.expiresAt<=Date.now()+1000) {state.reloadRecoveryStage="lock-unavailable";return false;}
        locks.push({scopeKey:key,token:lease.token,expiresAt:lease.expiresAt});
      }
      const latest=await storageGet(sourceScope),target=await storageGet(scope),journalNow=await storageReadKey(rolloverJournalKey());
      if(!unchanged()||!compatibleRolloverDraft(target,latest)||locks.some(lock=>lock.expiresAt<=Date.now()+1000)
        || (fromJournal?journalNow?.id!==marker.id:Boolean(journalNow?.id))
        || JSON.stringify(latest)!==JSON.stringify(source)) {state.reloadRecoveryStage="state-changed";return false;}
      const plan=reloadRecoveryPlan(latest,marker,scope,path,fromJournal);
      const head=plan?.target.queue[0];
      const accepted=reloadRecoveryFirstPrompt(marker,head,path,scope);
      if(!accepted||accepted.key!==evidence.key||(!manual&&!acceptedPromptTextMatches(accepted.user,head.text))) return false;
      head.status="awaiting-response";
      head.submission={...(head.submission||{}),prepared:false,scopeKey:scope,path,userKeyBefore:"",knownUserKeyBefore:"",userCountBefore:0,assistantCountBefore:0,assistantSignatureBefore:"",acceptedUserKey:accepted.key};
      const exact=accepted.exact && acceptedPromptTextMatches(accepted.user,head.text);
      const snapshot={...plan.target,scopeKey:scope,conversationId:scope.slice("conversation:".length),savedPath:path,rolloverDraft:null,
        pausedReason:exact?(plan.target.pausedReason==="stopped"?"stopped":""):"error",failureCode:exact?"":"handoff-text-mismatch",rolloverId:""};
      const writes={[getScopedStorageKey(scope)]:snapshot,[getScopedStorageKey(sourceScope)]:plan.source};
      if(fromJournal) writes[rolloverJournalKey()]=null;
      await (firefoxApi||chromeApi).storage.local.set(writes);
      state.rolloverJournal=null;state.rolloverBlock="";state.reloadRecoveryCandidate=null;state.reloadRecoveryStage="recovered";
      applySavedQueueState(snapshot);
      resetResponseMonitor({keepBusy:true});markManagerDirty();
      showToast(exact?"Queue recovered. Waiting for the already accepted response; no handoff will be resent.":"Queue recovered and PAUSED. The first message differs from the saved Start message. Correct it manually before Retry.",{duration:8000});
      return true;
    } catch (_) {storageFailure();return false;}
    finally {
      for(const {scopeKey,token} of locks) await sendLeaseMessage({type:"CQS_QUEUE_LEASE_RELEASE",scopeKey,token});
      state.rolloverRecovering=false;
      renderUi();requestAutoRun();
    }
  }

  // The clean route is derived from a verified durable journal, not from
  // a button. A text-only native maximum-length warning is sufficient.
  function canRetryRolloverNavigation(value,notice,now=Date.now()) {
    const journal=value.rolloverJournal;
    return Boolean(journal?.id && journal.id===value.rolloverId && (notice || journal.timeoutRecovery || journal.cleanProjectRoute===true)
      && (!value.rolloverNavigationAt || now-value.rolloverNavigationAt>=5000)
      && (value.rolloverNavigationAttempts||0)<3);
  }

  function canAutoStartLengthRollover(value,notice,now=Date.now()) {
    return Boolean(notice && hasUntransferredRolloverWork(value)
      && !value.userStopped && !["stopped","condition-met"].includes(value.pausedReason)
      && !value.rolloverId && !value.rolloverJournal?.id && !value.queueStartEditing
      && (!value.queue.some(item=>item.kind==="rollover") || interruptedExecutionReceipt(value))
      && String(value.newConversationMessage||"").trim()
      && (!value.queueStartAt || value.queueStartAt<=now)
      && now>=(value.rolloverRetryAt||0));
  }

  // Retry rounds use a wall-clock deadline, not the number of timer ticks.
  // Only reset transient navigation/DOM state. The durable failure marker,
  // uncertain submission, journal and transfer ID remain replay barriers.
  const ROLLOVER_WATCHDOG_MS=60000;

  function rolloverWatchdogMode(value,scope,path,evidence,now=Date.now()) {
    if(value.userStopped || value.abort || value.storageFault || value.running || value.runPromise
      || value.queueStartEditing || value.scopeSwitching || value.rolloverRecovering || value.scheduledSendActive
      || ["stopped","condition-met"].includes(value.pausedReason) || value.scopeKey!==scope
      || evidence.busy || evidence.draft || !evidence.ready
      || (value.queueStartAt && value.queueStartAt>now)) return "";
    const journal=value.rolloverJournal;
    if(journal?.id) {
      if(!validRolloverJournal(journal)) return "";
      if(path===journal.sourcePath && scope===journal.scope && value.rolloverId===journal.id
        && (evidence.notice || journal.timeoutRecovery || journal.cleanProjectRoute===true) && hasUntransferredRolloverWork(value)) return "journal-source";
      if(isVerifiedProjectDraft(path,journal.project) && isDraftScope(scope)) return "journal-draft";
      return "";
    }
    // An ID without this tab's journal may be owned by a different clean tab.
    // Never clear it or recreate a transaction solely because time elapsed.
    if(value.rolloverId || !evidence.notice || !evidence.sourceVerified
      || !hasUntransferredRolloverWork(value) || !String(value.newConversationMessage||"").trim()
      || (value.queue.some(item=>item.kind==="rollover")&&!interruptedExecutionReceipt(value))
      || (!value.rolloverBlock && value.lastFailureCode!=="conversation-length-limit")) return "";
    return "source";
  }

  function advanceRolloverWatchdog(previous,mode,scope,path,id,now=Date.now()) {
    if(!mode) return {record:null,restart:false};
    const key=JSON.stringify([mode,scope,path,id||""]);
    if(previous?.key!==key || !Number.isFinite(previous.since) || previous.since>now)
      return {record:{key,since:now,round:0},restart:false};
    if(now-previous.since<ROLLOVER_WATCHDOG_MS) return {record:previous,restart:false};
    return {record:{key,since:now,round:(previous.round||0)+1},restart:true};
  }

  function resetRolloverRetryRound(value,mode) {
    value.rolloverBlock="";
    value.lastError="";
    value.rolloverRetryAt=0;
    value.rolloverCleanRetryAt=0;
    value.rolloverBlankPath="";
    value.rolloverBlankSince=0;
    if(mode!=="journal-draft") {
      value.rolloverNavigationAt=0;
      value.rolloverNavigationAttempts=0;
    }
  }

  function tickRolloverWatchdog() {
    const scope=getScopeKeyForLocation(),path=location.pathname,notice=findConversationLimitNotice();
    const mode=rolloverWatchdogMode(state,scope,path,{
      notice:Boolean(notice),
      sourceVerified:Boolean(projectFromConversationPath(path)||state.standaloneRolloverConfirmed&&isStandaloneConversationPath(path)),
      busy:!state.rolloverJournal?.timeoutRecovery && !state.rolloverJournal?.cleanProjectRoute && rolloverSourceBusy(notice),
      draft:!state.rolloverJournal?.timeoutRecovery && !state.rolloverJournal?.cleanProjectRoute && Boolean(normalizeText(getComposerText())),
      ready:Boolean(state.rolloverJournal?.timeoutRecovery || state.rolloverJournal?.cleanProjectRoute) || (document.readyState==="complete" && Boolean(getComposerInput()))
    });
    const result=advanceRolloverWatchdog(state.rolloverWatchdog,mode,scope,path,state.rolloverJournal?.id);
    state.rolloverWatchdog=result.record;
    if(!result.restart) return;
    resetRolloverRetryRound(state,mode);
    // Rebase only the transient DOM monitor; persisted accepted keys remain
    // unchanged. The ordinary rollover path revalidates all evidence/leases.
    if(mode==="source") resetResponseMonitor({keepBusy:true});
    captureQueueDiagnostic("rollover-watchdog-restart","rollover-blocked","rollover");
    markManagerDirty();
    renderUi();
  }

  let sourceRolloverProbeAt=0;
  let sourceRolloverStatus="";
  async function recoverPendingSourceRollover(now=Date.now()) {
    const id=state.rolloverId,scope=state.scopeKey,path=location.pathname;
    if(!id || state.rolloverJournal?.id || !isConversationScope(scope) || state.scopeKey!==getScopeKeyForLocation()
      || state.userStopped || state.storageFault || state.pausedReason!=="error" || now<sourceRolloverProbeAt) return false;
    sourceRolloverProbeAt=now+15000;
    state.rolloverRecovering=true;
    try {
      const result=await sendExtensionMessage({type:"CQS_ROLLOVER_RECOVER_PENDING",id});
      if(state.scopeKey!==scope || getScopeKeyForLocation()!==scope || location.pathname!==path || state.rolloverId!==id || state.userStopped || state.storageFault) return false;
      sourceRolloverStatus=result?.ok?String(result.status||""):String(result?.reason||"background-unavailable");
      if(result?.ok && result.status==="committed") {
        const saved=await storageGet(scope);
        if(saved?.rolloverTransfer?.id===id && !saved.rolloverId && state.scopeKey===scope && getScopeKeyForLocation()===scope && state.rolloverId===id) {
          applySavedQueueState(saved);state.rolloverBlock="";markManagerDirty();
        }
      } else if(result?.ok && result.status==="reclaimed" && validRolloverJournal(result.journal)
        && result.journal.id===id && result.journal.scope===scope && result.journal.sourcePath===path) {
        state.rolloverJournal=result.journal;state.rolloverBlock="";
        state.rolloverNavigationAt=0;state.rolloverNavigationAttempts=0;
      }
      return true;
    } finally {state.rolloverRecovering=false;renderUi();}
  }

  async function checkRolloverRecovery() {
    if (!state.initialized || state.scopeSwitching || state.running || state.runPromise || state.queueStartEditing || state.scheduledSendActive || state.rolloverRecovering || state.storageFault || state.userStopped) {
      // In-flight operations can outlast a tick; preserve their deadline,
      // but a user stop or storage fault cancels the current retry round.
      if(state.userStopped || state.storageFault || state.running) state.rolloverWatchdog=null;
      return;
    }
    if (state.scopeKey !== getScopeKeyForLocation()) {state.rolloverWatchdog=null;return;}
    tickRolloverWatchdog();
    if(state.rolloverId && !state.rolloverJournal?.id && isConversationScope(state.scopeKey)) {
      await recoverPendingSourceRollover();return;
    }
    // Run this before handoff review or any paused-response retry. No
    // completed/visible response or retry button in the old chat is needed.
    if (!state.rolloverJournal?.id && !state.rolloverId && timeoutRolloverReceipt(state,state.scopeKey,location.pathname)) {
      await retryTimeoutRollover();return;
    }
    if (isConversationScope(state.scopeKey) && state.pausedReason==="error" && state.lastFailureCode==="handoff-text-mismatch"
      && state.queue[0]?.kind==="rollover" && state.queue[0].status==="awaiting-response" && Date.now()>=(state.originalHandoffRetryAt||0)) {
      state.originalHandoffRetryAt=Date.now()+15000;
      await retryAwaitingResponse(false);return;
    }
    if (isConversationScope(state.scopeKey) && !state.queue.length && !state.rolloverTransfer?.id && !state.rolloverJournal?.id && await recoverRolloverDraftAfterReload()) return;
    if (!state.rolloverJournal?.id) {
      // Also recover an idle/paused queue whose run never classified the
      // terminal warning (e.g. after reload or a hidden-tab interruption).
      const notice=state.queue.length?findConversationLimitNotice():null;
      if (canAutoStartLengthRollover(state,notice)
        && (projectFromConversationPath(location.pathname)||state.standaloneRolloverConfirmed&&isStandaloneConversationPath(location.pathname))
        && !rolloverSourceBusy(notice) && !normalizeText(getComposerText())) {
        state.rolloverRetryAt=Date.now()+10000;
        await retryConversationRollover();
      }
      return;
    }
    if (state.rolloverId && state.rolloverJournal.id===state.rolloverId && location.pathname===state.rolloverJournal.sourcePath) {
      // Do not wait indefinitely for the optional native Start new chat
      // button when the journal already authorizes a clean project route.
      const notice=findConversationLimitNotice();
      if(canRetryRolloverNavigation(state,notice)) navigateConversationRollover();
      return;
    }
    // A stalled destination may have been revoked by the source watchdog.
    // Do not resurrect its stale in-memory journal or navigate on its behalf.
    const observedJournal=state.rolloverJournal;
    const liveJournal=await storageReadKey(rolloverJournalKey());
    if(state.rolloverJournal!==observedJournal || state.storageFault || state.running || state.scopeSwitching || state.rolloverRecovering || state.userStopped) return;
    if(liveJournal?.id!==observedJournal.id) {
      state.rolloverJournal=null;state.rolloverBlock="";markManagerDirty();renderUi();return;
    }
    if (normalizeText(getComposerText()) && await recoverCarriedRolloverDraft()) return;
    if (await recoverConversationRollover(state.scopeKey)) {requestAutoRun();return;}
    if (isDraftScope(state.scopeKey) && (location.pathname==="/" || isVerifiedProjectDraft(location.pathname,state.rolloverJournal.project))
      && !getConversationTurns().length && getComposerInput() && !hasBusyEvidence()
      && !getActiveDictationControl() && !getTranscriptionIndicator()
      && (state.queue.length || state.queueStartAt || state.rolloverDraft?.id || state.scheduleItems.length
        || (location.pathname==="/" && (normalizeText(getComposerText()) || !canFallbackToProject(state.rolloverJournal,location.pathname))))) {
      // Keep the journal; an occupied draft must never spawn a new tab.
      blockRollover("target-draft-occupied");
      return;
    }
    const blankAllocated = canRecoverBlankRolloverRoute(state.rolloverJournal,location.pathname,state.rolloverNavigationAt)
      && !state.queue.length && !state.queueStartAt && !state.newConversationMessage && !state.autoStopEnabled && !state.useCurrentModel && state.pausedReason!=="condition-met" && !state.scheduleItems.length && rolloverDraftReady();
    if (blankAllocated) {
      if (state.rolloverBlankPath!==location.pathname) {state.rolloverBlankPath=location.pathname;state.rolloverBlankSince=Date.now();}
      else if (Date.now()-state.rolloverBlankSince>=2500) await openRolloverProject(false);
      return;
    }
    state.rolloverBlankPath="";state.rolloverBlankSince=0;
    // A SPA transition may expose the new URL before unmounting the old
    // transcript. Wait for a genuinely empty composer and draft. If the
    // native control landed on a generic home/same-project intermediate
    // route, use the verified original project's landing page exactly once.
    if (canFallbackToProject(state.rolloverJournal,location.pathname) && isDraftScope(state.scopeKey)
      && !state.queue.length && !state.queueStartAt && !state.scheduleItems.length
      && rolloverDraftReady()) {
      await openRolloverProject(false);
    }
  }

  function rolloverDraftReady() {
    return Boolean(getComposerInput() && !normalizeText(getComposerText()) && !hasBusyEvidence()
      && !getActiveDictationControl() && !getTranscriptionIndicator() && !getConversationTurns().length);
  }

  // Explicit recovery also works for legacy/expired journals. Never merge
  // into an existing conversation or overwrite a destination draft queue.
  async function openRolloverProject(manual,returnToSource=false) {
    if (manual && !returnToSource && normalizeText(getComposerText())) await recoverCarriedRolloverDraft();
    // Manual Recover also uses the existing source tab.
    if(manual && !returnToSource && state.rolloverJournal?.id && state.scopeKey===state.rolloverJournal.scope
      && location.pathname===state.rolloverJournal.sourcePath) {
      await navigateCleanRollover(state.rolloverJournal);
      return;
    }
    if (state.storageFault || state.running || state.runPromise || state.scopeSwitching || state.queueStartEditing
      || state.rolloverRecovering || state.scheduledSendActive || !validRolloverJournal(state.rolloverJournal)
      || getScopeKeyForLocation()!==state.scopeKey || normalizeText(getComposerText()) || hasBusyEvidence()
      || getActiveDictationControl() || getTranscriptionIndicator()) {
      if (manual) showToast("Stop the current queue and wait for ChatGPT to become idle before recovering.");
      return;
    }
    const journal=state.rolloverJournal, scope=state.scopeKey, path=location.pathname;
    if (isDraftScope(scope) && (state.queue.length || state.queueStartAt || state.rolloverDraft?.id || state.scheduleItems.length)) {
      if (manual) showToast("This draft already has queue data. Finish or preserve it in a conversation before recovering the original queue.");
      return;
    }
    state.rolloverRecovering=true;
    try {
      await state.pendingPersist;
      const stored=await storageReadKey(rolloverJournalKey());
      const source=await storageGet(journal.scope);
      if (!validRolloverJournal(stored) || stored.id!==journal.id || !source || source.rolloverId!==journal.id
        || source.pausedReason!=="error" || !Array.isArray(source.queue) || (!stored.timeoutRecovery && !String(source.newConversationMessage||"").trim())) {
        blockRollover("source-plan-invalid");return;
      }
      if (getScopeKeyForLocation()!==scope || location.pathname!==path || state.running || state.storageFault
        || normalizeText(getComposerText()) || hasBusyEvidence() || getActiveDictationControl() || getTranscriptionIndicator()) return;
      if (isDraftScope(scope) && ((state.newConversationMessage && state.newConversationMessage!==source.newConversationMessage) || (state.autoStopEnabled && source.autoStopEnabled!==true) || (state.useCurrentModel && source.useCurrentModel!==true) || state.pausedReason==="condition-met")) {
        blockRollover("target-settings-conflict");return;
      }
      const verifiedBlankAllocated=canRecoverBlankRolloverRoute(stored,path,state.rolloverNavigationAt) && state.rolloverBlankPath===path
        && Date.now()-state.rolloverBlankSince>=2500 && !state.queue.length && !state.queueStartAt && !state.newConversationMessage && !state.autoStopEnabled && !state.useCurrentModel && state.pausedReason!=="condition-met" && !state.scheduleItems.length;
      if (!manual && (!(canFallbackToProject(stored,path) || verifiedBlankAllocated) || !rolloverDraftReady())) return;
      if (manual && !returnToSource && isVerifiedProjectDraft(path,stored.project) && rolloverDraftReady()) {
        const now=Date.now();
        const refreshed={...stored,createdAt:now,navigationIntent:true,fallbackAt:0,sameTabNavigationAt:now};
        if (await storageWriteKey(rolloverJournalKey(),refreshed)) state.rolloverJournal=refreshed;
        return;
      }
      const now=Date.now();
      const next={...stored,...(manual?{createdAt:now,navigationIntent:true}:{}),fallbackAt:now,sameTabNavigationAt:now};
      if (!(await storageWriteKey(rolloverJournalKey(),next))) return;
      state.rolloverJournal=next;
      location.assign(returnToSource?stored.sourcePath:rolloverProjectPath(stored));
    } finally {
      state.rolloverRecovering=false;
      renderUi();
      if (manual && !returnToSource && isVerifiedProjectDraft(location.pathname,journal.project)) setTimeout(checkRolloverRecovery,300);
    }
  }

  class QueueAbortError extends Error {
    constructor(message = tr("已停止佇列發送。", "Queue sending was stopped.")) {
      super(message);
      this.name = "QueueAbortError";
    }
  }

  function throwIfAborted() {
    if (state.activeRunScope && getScopeKeyForLocation() !== state.activeRunScope) {
      if (!state.userStopped) state.runStopCause="state-changed";
      state.abort = true;
      throw new QueueAbortError(tr("聊天室已切換，佇列已留在原聊天室。", "The conversation changed. The queue remains in the original conversation."));
    }
    if (state.storageFault) throw new Error("Extension storage unavailable; queue paused");
    if(runningLeaseExpired(state)) markLeaseInterrupted(state.leaseFailure||"lease-lost");
    if (state.abort || state.rolloverJournal?.id) throw new QueueAbortError();
  }

  async function waitFor(fn, timeoutMs, errorMessage, stepMs = 250, ignoreAbort = false) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (!ignoreAbort) throwIfAborted();
      const result = fn();
      if (result) return result;
      await wait(stepMs);
    }
    throw new Error(errorMessage);
  }

  function safeFailureCode(value) {
    return /^(?:extension-context-invalid|storage-unavailable|completion-timeout|composer-draft|composer-timeout|send-control-timeout|submission-uncertain|state-changed|queue-error|native-stop-visible|streaming|active-work|dictation-active|composer-unavailable|idle-control-missing|conversation-view-not-current|completion-control-missing|assistant-response-missing|conversation-turns-not-detected|response-monitor-active|assistant-progress-not-observed|conversation-length-limit|rollover-blocked|work-input-or-activity|work-turn-incomplete|background-unavailable|runtime-disconnected|lease-storage-unavailable|lease-migration-wait|owned-by-another-tab|invalid-context|lease-lost|target-owned|lease-invalid-reply|lease-timeout|native-response-error|native-retry-exhausted|native-retry-click|reasoning-high-unavailable|scope-migration-wait|prepared-composer-wait|send-control-disabled|send-control-missing|handoff-unverified|handoff-text-mismatch|completion-save-failed|scope-acceptance-unverified|response-watchdog-blocked|response-watchdog-resend|response-timeout-rollover)$/.test(String(value || "")) ? String(value) : "";
  }

  function classifyQueueError(error, reason, storageFault = false) {
    let message = "";
    try { message = typeof error === "string" ? error : String(error?.message || ""); } catch (_) { return "extension-context-invalid"; }
    if (/dead object|deadobject|context invalid|extension context|disconnected port|invalidated/i.test(message)) return "extension-context-invalid";
    if (storageFault) return "storage-unavailable";
    if (/queue lease lost/i.test(message)) return "lease-lost";
    if (/Continuation handoff not yet verified/i.test(message)) return "handoff-unverified";
    if (/Continuation handoff differs/i.test(message)) return "handoff-text-mismatch";
    if (/Completed repetition could not be saved/i.test(message)) return "completion-save-failed";
    if (/Response watchdog/i.test(message)) return "response-watchdog-blocked";
    if (/Native response Retry exhausted/i.test(message)) return "native-retry-exhausted";
    if (/High reasoning effort could not be confirmed/i.test(message)) return "reasoning-high-unavailable";
    if (/completion could not be confirmed/i.test(message)) return safeFailureCode(reason) || "completion-timeout";
    if (/unqueued text|unsent text|already.*composer/i.test(message)) return "composer-draft";
    if (/composer could not be found/i.test(message)) return "composer-timeout";
    if (/send button did not become available/i.test(message)) return "send-control-timeout";
    if (/message was not sent|submission was confirmed/i.test(message)) return "submission-uncertain";
    if (/state changed|composer changed/i.test(message)) return "state-changed";
    return safeFailureCode(reason) || "queue-error";
  }

  function getConversationWaitReason() {
    if (findConversationLimitNotice()) return "conversation-length-limit";
    if(getConversationTailGap()) return "conversation-view-not-current";
    if (findErrorRetryButton()) return autoRetry.exhausted ? "native-retry-exhausted" : "native-response-error";
    const composerReason = getComposerWaitReason();
    if (composerReason) return composerReason;
    if (!isConversationViewCurrent()) return "conversation-view-not-current";
    const latestRole = getLatestConversationRole();
    if (latestRole === "assistant") return getAssistantCompletionControl() ? "" : "completion-control-missing";
    if (latestRole === "user") return getCurrentWorkCompletion() ? "" : "assistant-response-missing";
    // In a known conversation, missing turn markup is not evidence of completion.
    if (getConversationId()) return "conversation-turns-not-detected";
    return state.responseMonitor.active || state.responseMonitor.pendingUser ? "response-monitor-active" : "";
  }

  function isConversationReadyToSubmit() {
    return !getConversationWaitReason();
  }

  // Diagnostics are structural only. Never read text, input values, cookies,
  // URLs, identifiers, arbitrary attributes or credentials for this report.
  const diagnosticSelectors = Object.freeze({
    composer: "[contenteditable='true'],[data-composer-markdown]",
    composerControls: "[data-composer-surface-variant] button,fieldset button",
    copies: "button[aria-label*='Copy'],button[data-testid*='copy']",
    turns: "[data-message-author-role],[data-turn],[data-markdown-text-style],[data-message-role],[data-author-role],article,[data-testid^='conversation-turn-'],[data-talvt-turn-state],[data-final-response],[data-accepted-prompt-id]",
    work: "[aria-busy='true'],[data-response-starting],[data-is-streaming='true'],[data-status='running'],[data-state='loading'],[role='progressbar'],.result-streaming",
    stop: "button[aria-label*='Stop'],button[data-testid*='stop']",
    status: "[role='status'],[aria-live='polite'],[aria-live='assertive']",
    alerts: "[role='alert']",
    retryControls: "button[aria-label*='Retry' i],button[aria-label*='Try again' i],button[title*='Retry' i],button[data-testid*='retry' i],[role='button'][aria-label*='Retry' i]",
    workControls: "[data-request-input-activity-root] [role='dialog'],[data-request-input-activity-root] [role='alertdialog'],[data-request-input-activity-root] [aria-busy='true'],[data-request-input-activity-root] [data-status='running']"
  });
  const diagnosticSafeValues = /^(?:true|false|open|closed|idle|loading|pending|running|in_progress|completed|complete|done|failed|cancelled|canceled|user|assistant|system|tool|user-message|assistant-message|exclude|include|group|status|alert|button|textbox|progressbar|article|main|polite|assertive|off|on|default|single-line|multi-line|Retry|Try again|Retry response|Retry generation|retry-button|retry-response-button|retry-generation-button|retry-error-button|error-retry-button|retry-turn-action-button|Copy|Copy message|Copy response|Copy code|Good response|Bad response|Thumbs up|Thumbs down|Start Voice|Dictate|Stop|Stop generating|Stop response|Stop work|Stop task|Send|Submit|submit|reset|Send prompt|Send message|Ask ChatGPT|Work with ChatGPT|multiline|composer-submit-button|composer-send-button|send-button|stop-button|composer-stop-button|copy-turn-action-button|copy-response-button|good-response-turn-action-button|bad-response-turn-action-button)$/i;
  function diagnosticNode(node) {
    if (!node) return null;
    const attrs = {};
    for (const attr of [...(node.attributes || [])].slice(0, 80)) {
      if (!/^(?:data-[a-z0-9_-]+|aria-[a-z0-9_-]+|role|contenteditable|hidden|inert|disabled|type)$/i.test(attr.name)) continue;
      attrs[attr.name] = diagnosticSafeValues.test(attr.value) ? attr.value : attr.value === "" ? "" : "[redacted]";
    }
    // Only known structural class tokens; arbitrary class strings may contain IDs.
    const classes = [...(node.classList || [])].filter(c => /^(?:ProseMirror|result-streaming|group\/activity-header|button-icon|markdown|sr-only|hidden|contents|flex|grid|relative|absolute|truncate|animate-[a-z-]+|shimmer[a-z-]*)$/.test(c)).slice(0, 20);
    return { tag: node.tagName, attrs, classes, visible: isVisible(node), disabled: Boolean(node.disabled || node.getAttribute?.("aria-disabled")==="true") };
  }
  function diagnosticAncestry(node) {
    const chain = [];
    for (let n = node; n && chain.length < 12; n = n.parentElement) chain.push(diagnosticNode(n));
    return chain;
  }
  function captureQueueDiagnostic(trigger, reason = state.queueWaitReason, phase = state.queueWaitPhase) {
    try {
      const monitor = state.responseMonitor;
      const groups = {};
      for (const [name, selector] of Object.entries(diagnosticSelectors)) {
        const nodes = [...document.querySelectorAll(selector)].filter(n => !isCqsUi(n));
        // Capture the newest candidates and their parents, including hidden controls.
        groups[name] = { total: nodes.length, candidates: nodes.slice(-16).map(diagnosticAncestry) };
      }
      const input = getComposerInput();
      const root = getComposerRoot();
      const limitNotice = findConversationLimitNotice();
      const report = {
        schema: "cqs.queue.diagnostics.v1", capturedAt: new Date().toISOString(),
        version: (firefoxApi || chromeApi)?.runtime?.getManifest?.().version || "unknown",
        trigger, reason: reason || "unknown", phase: phase || "unknown",
        waitMs: state.queueWaitSince ? Date.now() - state.queueWaitSince : 0,
        backgroundHealth:{...queueHealth,lastTickAgeMs:queueHealth.lastTickAt?Math.max(0,Date.now()-queueHealth.lastTickAt):null},
        queue: { count: state.queue.length, autoStopEnabled: state.autoStopEnabled===true, useCurrentModel:state.useCurrentModel===true, remainingSends: queueRemainingSends(state.queue)===Infinity?"unlimited":queueRemainingSends(state.queue), running: state.running, pausedReason: state.pausedReason,
          startScheduled: state.queueStartAt > 0, startPending: queueStartPending(),
          status: state.queue[0]?.status || "", failureCode: safeFailureCode(state.lastFailureCode), scheduled: state.scheduledSendActive,
          scopeMatches: state.scopeKey === getScopeKeyForLocation(), scopeSwitching:state.scopeSwitching,
          activeScopeMatches:state.activeRunScope===getScopeKeyForLocation(), leaseScopeMatches:state.leaseScope===getScopeKeyForLocation(),
          draftMigrationStage:state.draftMigrationStage, runStopCause:safeFailureCode(state.runStopCause), leaseTransferInFlight:state.leaseTransferInFlight,
          runStage:state.runStage, handoffMarkerPresent:Boolean(state.rolloverDraft?.id), handoffMarkerAccepted:Boolean(state.rolloverDraft?.acceptedUserKey),
          reloadRecoveryStage:state.reloadRecoveryStage, reloadRecoveryCandidateCount:state.reloadRecoveryCandidate?.scope===state.scopeKey?state.reloadRecoveryCandidate.count:0,
          headKind:state.queue[0]?.kind||"ordinary", bootstrapPhase:state.queue[0]?.bootstrapPhase||"",
          bootstrapReceiptPresent:Boolean(state.queue[0]?.bootstrapReceipt),
          bootstrapReceiptRouteMatches:state.queue[0]?.bootstrapPhase==="execute"?bootstrapExecutionRoute(state.queue[0]):null,
          bootstrapReceiptUserMatches:state.queue[0]?.bootstrapPhase==="execute"?state.queue[0]?.bootstrapReceipt?.userKey===getTurnIdentity(getLatestUserTurn(),"user"):null,
          bootstrapRetryPending:Boolean(state.bootstrapRetry && Date.now()<state.bootstrapRetry.at),
          bootstrapRetryEligible:bootstrapRetryCandidate(state,state.scopeKey,location.pathname),
          bootstrapPreparedEditorOwned:state.queue[0]?.bootstrapPhase==="execute" && state.queue[0]?.status==="prepared"?bootstrapUnsentEditor(state.queue[0]):null,
          acceptedCompletionIdentity:Boolean(completedAcceptedSubmissionKey(state.queue[0])),
          acceptedCompletionRouteKind:state.queue[0]?.submission?.scopeKey===getScopeKeyForLocation()?"conversation":draftSubmissionRouteMatches(state.queue[0]?.submission)?"migrated-draft":"unmatched",
          acceptedCompletionEvidencePresent:Boolean(acceptedCompletionEvidence(state.queue[0])),
          acceptedCompletionNativeMatches:acceptedCompletionEvidence(state.queue[0])?.sameNative??null,
          acceptedResponseRetryEligible:acceptedResponseRetryCandidate(state,state.scopeKey,location.pathname),
          acceptedResponseRetryPending:Boolean(state.acceptedResponseRetry && Date.now()<state.acceptedResponseRetry.at),
          handoffBindingPresent:Boolean(state.rolloverDraft?.binding||state.rolloverJournal?.binding),
          handoffBindingMatches:state.rolloverDraft?.binding?rolloverTargetPromptMatches(state,state.rolloverDraft,state.queue[0]):null,
           autoStopEditBlock:autoStopEditBlock(),
          acceptedReceiptPresent:Boolean(state.queue[0]?.submission?.acceptedUserKey),
          acceptedReceiptRouteMatches:Boolean(state.queue[0]?.submission&&(state.queue[0].submission.scopeKey===getScopeKeyForLocation()&&state.queue[0].submission.path===location.pathname||draftSubmissionRouteMatches(state.queue[0].submission))),
          missingResponseReloads:Number(state.queue[0]?.submission?.missingResponseReloads)||0,
          responseAttemptAgeMs:Math.max(0,Date.now()-(Number(state.queue[0]?.submission?.submittedAt)||Date.now())),
          watchdogStopPending:Boolean(state.queue[0]?.submission?.watchdogStopAt),
          watchdogResendPending:Boolean(state.queue[0]?.responseRetry),
        hardTimeoutWaitAgeMs:state.queue[0]?.waitStartedAt?Math.max(0,Date.now()-state.queue[0].waitStartedAt):0,
        hardTimeoutDue:Boolean(timeoutRolloverReceipt(state,state.scopeKey,location.pathname)),
        hardTimeoutTransfer:Boolean(state.rolloverJournal?.timeoutRecovery),
        sourceRolloverStatus,
          hasLease: Boolean(state.leaseToken),
          leaseFailure: state.leaseFailure ? normalizeLeaseFailure(state.leaseFailure) : "",
          lastLeaseAttempt:state.lastLeaseAttemptScope===state.scopeKey?state.lastLeaseAttempt:null,
          leaseFailureCount: state.leaseFailureCount, leaseValid: Boolean(state.leaseToken && state.leaseExpiresAt>Date.now()),
          leaseInterrupted: state.leaseInterrupted, leaseRemainingMs: Math.max(0,state.leaseExpiresAt-Date.now()), userStopped: state.userStopped,
          handoffConfigured: Boolean(state.newConversationMessage.trim()), transferPending: Boolean(state.rolloverId || state.rolloverJournal?.id), transferCommitted:Boolean(state.rolloverTransfer?.id), interruptedExecutionEligible:Boolean(interruptedExecutionReceipt(state)), interruptedExecutionAuthorized:Boolean(state.rolloverJournal?.interruptedExecution), transferMovedCount:state.rolloverTransfer?.movedCount??null, transferRetainedCount:state.rolloverTransfer?.retainedCount??null, rolloverBlock: state.rolloverBlock },
        page: { conversation: Boolean(getConversationId()), visibility: document.visibilityState,
          readyState: document.readyState, focused: document.hasFocus() },
        signals: { composer: diagnosticAncestry(input), composerRoot: diagnosticAncestry(root),
          workMode: isWorkComposer(input), workTerminal: Boolean(getCurrentWorkCompletion()),
          lengthNotice: Boolean(limitNotice), lengthButton: Boolean(limitNotice?.button),
          lengthNativeAlert: Boolean(limitNotice?.node?.closest("aside[role='alert']")),
          preparedHead: state.queue[0]?.status==="prepared",
          preparedComposerMatches: ownsPreparedComposer(state.queue[0]),
          preparedTextMatches: state.queue[0]?.status === "prepared" && composerTextMatches(state.queue[0].text),
          preparedDraftComparison:state.queue[0]?.status==="prepared"?composerMismatchDiagnostic(state.queue[0].text):null,
          preparedScopeMatches: state.queue[0]?.submission?.scopeKey === getScopeKeyForLocation(),
          preparedPathMatches: state.queue[0]?.submission?.path === location.pathname,
          preparedUserMatches: state.queue[0]?.submission?.userKeyBefore === getTurnIdentity(getLatestUserTurn(),"user"),
          preparedAssistantSignatureMatches: state.queue[0]?.submission?.assistantSignatureBefore === getLastAssistantSignature(),
          preparedAssistantTurnMatches: state.queue[0]?.status === "prepared" && preparedAssistantMatches(state.queue[0].submission,true),
          preparedRetryNeedsReview: preparedRetryNeedsReview(state.queue[0]),
          preparedManualSubmissionAccepted: preparedSubmissionAccepted(state.queue[0]),
          acceptedPromptComparison:state.queue[0]?.submission?acceptedPromptTextEvidence(getLatestUserTurn(),state.queue[0].text):null,
          rolloverNavigationAttempts: state.rolloverNavigationAttempts,
          rolloverWatchdogRound: state.rolloverWatchdog?.round||0,
          rolloverWatchdogRemainingMs: state.rolloverWatchdog?Math.max(0,ROLLOVER_WATCHDOG_MS-(Date.now()-state.rolloverWatchdog.since)):null,
          rolloverDraftRouteVerified: Boolean(state.rolloverJournal?.id && isVerifiedProjectDraft(location.pathname,state.rolloverJournal.project)),
          rolloverSameProject: Boolean(state.rolloverJournal?.id && sameProject(projectSegment(location.pathname),state.rolloverJournal.project)),
          rolloverGenericHome: location.pathname==="/",
          projectRouteVerified: Boolean(projectFromConversationPath(location.pathname)),
          sourceRouteKind:projectFromConversationPath(location.pathname)?"project":isStandaloneConversationPath(location.pathname)?"bare-conversation":"other",
          standaloneRolloverConfirmed:state.standaloneRolloverConfirmed,
          draftPresent: Boolean(normalizeText(getComposerText())), send: diagnosticAncestry(getSendButton(true)),
          sendIncludingDisabled: diagnosticAncestry(getSendButton(false)),
          voice: diagnosticAncestry(getIdleVoiceButton()), stop: diagnosticAncestry(getNativeStopButton()),
          streaming: diagnosticAncestry(getStreamingIndicator()), activeWork: diagnosticAncestry(getActiveWorkIndicator()),
          completion: diagnosticAncestry(getAssistantCompletionControl()), nativeRetry: diagnosticAncestry(findErrorRetryButton()),
          nativeStreamRetryAlert:diagnosticAncestry(findErrorRetryEvidence()?.streamAlert?findErrorRetryEvidence()?.errorNode:null),
          streamRecoveryPending:Boolean(state.queue[0]?.streamRecovery),streamRecoveryAttempts:state.queue[0]?.streamRecovery?.attempts||0,
          nativeRetryAttempts:autoRetry.count, nativeRetryExhausted:autoRetry.exhausted,
          reasoningEffort:reasoningEffortStatus(), reasoningSelectionStage:reasoningPreference.stage,
          reasoningSelectionFailure:reasoningPreference.lastFailure,
          latestRole: getLatestConversationRole(),
          counts: getConversationCounts(), currentView: isConversationViewCurrent(),
        virtualizedTailGap:Boolean(getConversationTailGap()),
        tailRecoveryAttempts:queueTailRecovery?.scope===state.scopeKey?queueTailRecovery.attempts:0,
        tailRecovery:queueTailRecovery?.scope===state.scopeKey?{
          elapsedMs:Math.max(0,Date.now()-queueTailRecovery.since),status:queueTailRecovery.status||"",
          before:queueTailRecovery.before??null,after:queueTailRecovery.after??null,max:queueTailRecovery.max??null,
          probeStatus:queueTailRecovery.probeStatus||"",probing:Boolean(queueTailRecovery.probing),
        }:null,
        tailRecoveryReloaded:Boolean(state.queue[0]?.submission?.tailRecoveryReloadAt),
        beforeSendRecovery:beforeSendRecovery?.scope===state.scopeKey?{
          status:beforeSendRecovery.status,probing:Boolean(beforeSendRecovery.probing),
          elapsedMs:Math.max(0,Date.now()-beforeSendRecovery.since),
          reloadBudgetPresent:Boolean(state.queue[0]?.beforeSendReloadKey),
        }:null,
          latestUser: diagnosticAncestry(getLatestUserTurn()), latestAssistant: diagnosticAncestry(getLatestAssistantTurn()) },
        monitor: { active: monitor.active, pendingUser: monitor.pendingUser, assistantSeen: monitor.assistantSeen,
          activitySeen: monitor.activitySeen, stableIdleTicks: monitor.stableIdleTicks },
        groups
      };
      state.lastQueueDiagnostic = report;
      preserveUnfocusedDiagnostic(report);
      // Dedicated extension storage only, no webpage localStorage fallback.
      try {
        const storage = (firefoxApi || chromeApi)?.storage?.local;
        if (storage) Promise.resolve(storage.set({ [QUEUE_DIAGNOSTIC_KEY]: report, ...(state.tabId>=0?{[QUEUE_DIAGNOSTIC_KEY+":"+state.tabId]:report}:{}) })).catch(() => {});
      } catch (_) {}
      console.info("[CQS] diagnostic captured: " + trigger + " / " + report.reason + " / " + report.phase);
      return report;
    } catch (_) {
      // A DOM probe or invalidated context must not erase the reason for failure.
      const report = { schema: "cqs.queue.diagnostics.v1", capturedAt: new Date().toISOString(), trigger, reason: safeFailureCode(reason) || "queue-error", phase: phase || "unknown", partial: true, reasoningSelectionFailure:reasoningPreference.lastFailure, lastLeaseAttempt:state.lastLeaseAttemptScope===state.scopeKey?state.lastLeaseAttempt:null };
      state.lastQueueDiagnostic = report;
      preserveUnfocusedDiagnostic(report);
      try { Promise.resolve((firefoxApi || chromeApi).storage.local.set({ [QUEUE_DIAGNOSTIC_KEY]: report, ...(state.tabId>=0?{[QUEUE_DIAGNOSTIC_KEY+":"+state.tabId]:report}:{}) })).catch(() => {}); } catch (_) {}
      console.warn("[CQS] diagnostic partial: " + report.reason);
      return report;
    }
  }
  async function exportQueueDiagnostic() {
    let previous = state.lastQueueDiagnostic;
    try {
      if (!previous && (firefoxApi||chromeApi)?.storage?.local && state.tabId>=0) previous = (await (firefoxApi||chromeApi).storage.local.get(QUEUE_DIAGNOSTIC_KEY+":"+state.tabId))[QUEUE_DIAGNOSTIC_KEY+":"+state.tabId];
    } catch (_) {}
    // Read saved evidence before manual capture can replace the ordinary
    // previous snapshot. Independent background and focus logs stay intact.
    await focusTraceWrites.catch(()=>{});
    let focusTrace=null,backgroundTrace=null,unfocusedEntry=null,unfocusedFailure=null;
    try {
      if(state.tabId>=0) {
        const keys=[FOCUS_TRACE_KEY,"cqs_queue_background_trace_v1:","cqs_queue_unfocused_entry_v1:","cqs_queue_unfocused_failure_v1:"].map(prefix=>prefix+state.tabId);
        const saved=await (firefoxApi||chromeApi).storage.local.get(keys);
        [focusTrace,backgroundTrace,unfocusedEntry,unfocusedFailure]=keys.map(key=>saved?.[key]||null);
      }
    } catch (_) {}
    const current = captureQueueDiagnostic("manual", state.queueWaitReason || getConversationWaitReason(), state.queueWaitPhase);
    const blob = new Blob([JSON.stringify({ previous: previous || null, current, focusTrace,backgroundTrace,unfocusedEntry,unfocusedFailure }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "cqs-diagnostic-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json";
    document.documentElement.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function reportQueueWait(reason, phase) {
    const now = Date.now();
    if (state.queueWaitReason !== reason || state.queueWaitPhase !== phase) {
      state.queueWaitReason = reason;
      state.queueWaitPhase = phase;
      state.queueWaitSince = now;
      state.queueWaitCaptured = false;
    }
    const active = ["native-stop-visible", "streaming", "active-work", "dictation-active"].includes(reason);
    if (reason && !state.queueWaitCaptured && now - state.queueWaitSince >= (active ? 120000 : 15000)) {
      state.queueWaitCaptured = true;
      captureQueueDiagnostic("prolonged-wait", reason, phase);
    }
    const key = phase + ":" + reason;
    if (state.lastQueueWaitKey === key && now - (state.lastQueueWaitAt || 0) < 30000) return;
    state.lastQueueWaitKey = key;
    state.lastQueueWaitAt = now;
    console.info("[CQS] queue readiness: " + phase + " / " + (reason || "ready"));
  }

  // stucj.json: a final response was observed as complete, then the same
  // mounted native turn regressed to in_progress before the next send.
  // Do not turn a visible final fragment or an idle composer into proof
  // of completion. Verify the current API branch and repair the DOM by
  // reloading; the normal readiness/Auto Stop gates remain authoritative.
  let beforeSendRecovery=null;
  function beforeSendNativeUserMatches(user,key,id) {
    if(!user || typeof id!=="string" || !id) return false;
    if(key.startsWith("user:id:"+id+":") || key.startsWith("user:virtual:"+contentFingerprint(id)+":")) return true;
    // Modern native user wrappers expose accepted prompt and search IDs.
    // Only exact tokens on the actual user wrapper count; never search
    // the assistant body, text, or arbitrary ancestors for an ID.
    for(const attr of ["data-message-id","data-accepted-prompt-id","data-chatgpt-search-message-ids"]) {
      const raw=user.getAttribute?.(attr);
      if(raw===id) return true;
      if(attr==="data-chatgpt-search-message-ids" && typeof raw==="string") {
        try {const ids=JSON.parse(raw);if(Array.isArray(ids)&&ids.some(v=>v===id))return true;} catch (_) {}
        if(raw.split(/[\s,;]+/).includes(id)) return true;
      }
    }
    return false;
  }

  function beforeSendTerminalProof(messages,user,key) {
    if(!Array.isArray(messages)) return "";
    const index=messages.findLastIndex(m=>m?.author?.role==="user"
      && !m.metadata?.is_hidden && !m.metadata?.is_visually_hidden_from_conversation && !m.metadata?.is_user_system_message);
    const accepted=messages[index],final=messages.at(-1);
    if(index<0 || index>=messages.length-1 || !beforeSendNativeUserMatches(user,key,accepted?.id)) return "";
    if(final?.author?.role!=="assistant" || final.end_turn!==true || final.status!=="finished_successfully"
      || (final.channel && final.channel!=="final") || (final.recipient && final.recipient!=="all")
      || final.metadata?.is_hidden || final.metadata?.is_visually_hidden_from_conversation) return "";
    return accepted.id;
  }

  function beforeSendRecoveryEvidence(now=Date.now()) {
    const scope=state.scopeKey,path=location.pathname,head=state.queue[0];
    const prepared=head?.status==="prepared" && head.submission?.prepared===true && !head.submission.acceptedUserKey;
    if(!state.initialized || !head || (!prepared && (!["pending","waiting"].includes(head.status) || head.submission)) || head.responseRetry || head.streamRecovery
      || (prepared && (!preparedViewMatches(head,true) || !ownsPreparedComposer(head)))
      || timeoutRolloverReceipt(state,scope,path,now)
      || !state.running || state.abort || state.userStopped || state.pausedReason || state.storageFault
      || state.scopeSwitching || state.leaseInterrupted || state.leaseTransferInFlight || state.rolloverId || state.rolloverJournal?.id
      || state.rolloverRecovering || state.queueStartEditing || state.scheduledSendActive || state.queueMessageEditor
      || state.schedulePanelOpen || state.dictationFinalizing || queueStartPending()
      || !isConversationScope(scope) || getScopeKeyForLocation()!==scope || state.activeRunScope!==scope
      || state.leaseScope!==scope || !state.leaseToken || state.leaseExpiresAt<=now
      || state.queueWaitPhase!=="before-send" || state.queueWaitReason!=="completion-control-missing"
      || !(state.queueWaitSince>0) || now-state.queueWaitSince<60000
      || document.readyState!=="complete" || navigator.onLine===false
      || !isConversationViewCurrent() || getConversationTailGap() || getLatestConversationRole()!=="assistant"
      || !responseRetryIdle() || (!prepared && normalizeText(getComposerText())) || findConversationLimitNotice() || findErrorRetryButton()
      || getConversationWaitReason()!=="completion-control-missing"
      || [...document.querySelectorAll("[role='dialog'],[role='alertdialog'],[aria-modal='true']")].some(n=>isVisible(n)&&!isCqsUi(n))) return null;
    const user=getLatestUserTurn(),assistant=getLatestAssistantTurn();
    const owner=assistant?.closest?.("[data-talvt-turn-state]"),modern=getModernTurnEvidence(assistant);
    const key=getTurnIdentity(user,"user"),signature=getLastAssistantSignature();
    if(!owner || owner!==user?.closest?.("[data-talvt-turn-state]") || !modern?.current || modern.complete
      || owner.getAttribute("data-talvt-turn-state")!=="in_progress"
      || !assistant?.matches?.("[data-final-response][data-chatgpt-assistant-response]")
      || !isVisible(assistant) || isCqsUi(assistant) || !/^user:(?:id|virtual):/.test(key) || !signature) return null;
    return {scope,path,head,user,key,signature,prepared,submission:head.submission};
  }

  async function maybeRecoverBeforeSendCompletion(now=Date.now()) {
    const ev=beforeSendRecoveryEvidence(now);
    if(!ev) {beforeSendRecovery=null;return false;}
    const old=beforeSendRecovery;
    const same=old?.scope===ev.scope && old.path===ev.path && old.head===ev.head && old.key===ev.key && old.signature===ev.signature
      && old.prepared===ev.prepared && old.submission===ev.submission;
    const record=same?old:{...ev,since:now,at:0,status:"observed"};
    beforeSendRecovery=record;
    const stillCurrent=()=>{
      const current=beforeSendRecoveryEvidence();
      return Boolean(beforeSendRecovery===record && current && current.scope===ev.scope && current.path===ev.path
        && current.head===ev.head && current.key===ev.key && current.signature===ev.signature
        && current.prepared===ev.prepared && current.submission===ev.submission);
    };
    if(record.probing || (record.at && now-record.at<60000) || record.status==="reload-budget-used") return false;
    const api=window.__CQS_CONVERSATION_API__;
    if(typeof api?.readConversation!=="function" || typeof api?.activeMessages!=="function") {record.status="api-unavailable";return false;}
    record.at=now;record.probing=true;record.status="checking";
    try {
      const result=await api.readConversation();
      if(!stillCurrent() || !result?.ok || result.conversationId!==ev.scope.slice("conversation:".length)) {record.status="api-unverified";return false;}
      const id=beforeSendTerminalProof(api.activeMessages(result.conversationData),getLatestUserTurn(),ev.key);
      if(!id) {record.status="terminal-unverified";return false;}
      const budgetKey=contentFingerprint(ev.scope+"|"+id);
      if(ev.head.beforeSendReloadKey===budgetKey) {record.status="reload-budget-used";return false;}
      await ensureQueueLeaseBeforeSend(ev.scope);
      if(!stillCurrent()) {record.status="state-changed";return false;}
      ev.head.beforeSendReloadKey=budgetKey;
      if(!(await storageSet(state,ev.scope))) {record.status="save-failed";return false;}
      if(!stillCurrent()) {record.status="state-changed";return false;}
      record.status="reload";
      captureQueueDiagnostic("before-send-completion-reload","completion-control-missing","before-send");
      location.reload();
      return true;
    } catch (_) {record.status="probe-failed";return false;}
    finally {record.probing=false;}
  }

  async function waitUntilReadyBeforeSend(timeoutMs = Infinity, preparedItem = null) {
    const start = Date.now();
    let stableTicks = 0;
    let lastSignature = "";
    let lastUserKey = "";
    let streamObservation=null;
    while (Date.now() - start < timeoutMs) {
      throwIfAborted();
      throwIfQueueHardTimeout();
      throwIfConversationLimit();
      if (manualPasteBlocksComposer()) throw new Error(manualAttachmentGuardMessage);
      if (normalizeText(getComposerText()) && !ownsPreparedComposer(preparedItem)) {
        if (preparedItem?.status === "prepared" && composerTextMatches(preparedItem.text)) {
          throw new Error("Prepared composer view state changed before submission; the draft and queue were preserved.");
        }
        throw new Error(tr("偵測到 ChatGPT 輸入框已有未加入的文字。為避免覆蓋，佇列已暫停；請先將該文字加入佇列或清空輸入框後重試。", "Unqueued text is already in the ChatGPT composer. The queue was paused to avoid overwriting it. Queue or clear that text, then retry."));
      }
      responseMonitorTick();
      const signature = getLastAssistantSignature();
      const userKey = getTurnIdentity(getLatestUserTurn(), "user");
      if (signature !== lastSignature || userKey !== lastUserKey) {
        lastSignature = signature;
        lastUserKey = userKey;
        stableTicks = 0;
      }
      // A tool can work silently for minutes. Text stability and an enabled Send
      // button never substitute for a completion control on the current response.
      const retryItem=state.queue?.[0]?.responseRetry?state.queue[0]:null;
      const reason = retryItem ? (responseRetryReady(retryItem)?"":"response-watchdog-blocked") : getConversationWaitReason();
      const stream=!retryItem && !preparedItem ? findErrorRetryEvidence() : null;
      if(stream?.streamAlert && !nativeRetryHardBlocked(stream)) {
        const observation=observeStreamError(streamObservation,stream);
        streamObservation=observation.record;
        if(observation.ready) {
          if(streamRecoveryEligible(state.queue[0],stream) && await stageStreamRecovery(state.queue[0],stream)) return "stream-recovery";
          if(streamRecoveryRequiresManual(state.queue[0]) && !state.scheduledSendActive)
            throw new Error("Response watchdog: stream recovery requires manual review of the Start or Work prompt; queue preserved.");
        }
      } else streamObservation=null;
      reportQueueWait(reason, "before-send");
      if(!retryItem && reason==="completion-control-missing") {
        void maybeRecoverBeforeSendCompletion();
      } else beforeSendRecovery=null;
      if (!reason) {
        stableTicks += 1;
        if (stableTicks >= 3) return;
      } else {
        stableTicks = 0;
      }
      renderUi();
      await waitForQueuePoll();
    }
    throw new Error(tr("尚未確認 ChatGPT 已完成回覆，佇列已暫停。請確認回覆完成後再繼續。", "ChatGPT response completion could not be confirmed. The queue is paused; confirm the response is finished before continuing."));
  }

  // A prepared draft is owned only in its original scope and user turn.
  // A native assistant turn can re-render when the composer receives focus
  // (innerText includes layout-dependent whitespace and presentation changes).
  function preparedViewMatches(item, allowAssistantRenderChange = false) {
    const snapshot=item?.submission;
    return Boolean(item?.status==="prepared" && snapshot?.prepared===true
      && snapshot.scopeKey===getScopeKeyForLocation() && snapshot.path===location.pathname
      && getTurnIdentity(getLatestUserTurn(),"user")===snapshot.userKeyBefore
      && preparedAssistantMatches(snapshot, allowAssistantRenderChange));
  }

  function preparedAssistantMatches(snapshot, allowRenderChange = false) {
    const before = snapshot?.assistantSignatureBefore;
    const current = getLastAssistantSignature();
    if (current === before) return true;
    if (!allowRenderChange || typeof before !== "string") return false;
    // Only native message IDs or virtual turn keys are strong identities.
    // Never relax text-derived identities, positional IDs, or missing turns.
    const nativeKey = (signature) => signature.match(/^(assistant:(?:id:.+|virtual:\d+:[0-9a-f]+)):\d+:[0-9a-f]+$/)?.[1] || "";
    const key = nativeKey(before);
    return Boolean(key && key === nativeKey(current));
  }

  function ownsPreparedComposer(item) {
    return preparedViewMatches(item, true) && composerTextMatches(item.text);
  }

  // A stable native accepted prompt, not a cleared composer or changed count,
  // identifies a particular repetition across re-render and Retry.
  function acceptedSubmissionKey(item) {
    const snapshot=item?.submission;
    if (!snapshot || normalizeText(getComposerText())) return "";
    const current=getScopeKeyForLocation();
    if (snapshot.scopeKey!==current && !draftSubmissionRouteMatches(snapshot,current)) return "";
    if (snapshot.scopeKey===current && snapshot.path!==location.pathname) return "";
    const user=getLatestUserTurn(),key=getTurnIdentity(user,"user");
    const nativeKey=value=>String(value||"").match(/^(user:(?:id:.+|virtual:\d+:[0-9a-f]+)):\d+:[0-9a-f]+$/)?.[1] || "";
    const actual=nativeKey(key);
    if (!actual || actual===nativeKey(snapshot.userKeyBefore) || actual===nativeKey(snapshot.knownUserKeyBefore)
      || !acceptedPromptTextMatches(user,item.text)) return "";
    if (snapshot.acceptedUserKey && snapshot.acceptedUserKey!==key) return "";
    return key;
  }

  // Completion and resending have different proof requirements. Once a
  // strong native acceptance key was durably captured, matching that exact
  // key plus its own terminal final response proves completion even when the
  // rich-text renderer can no longer reproduce the original prompt string.
  // Never use this exception for Stop, resend or an ambiguous submission.
  function acceptedCompletionEvidence(item) {
    const sent=item?.submission,scope=state.scopeKey,path=location.pathname;
    if(state.queue[0]!==item || item?.status!=="awaiting-response" || !sent || sent.prepared===true
      || sent.watchdogStopAt || !/^user:(?:id|virtual):/.test(sent.acceptedUserKey||"")
      || !isConversationScope(scope) || scope!==getScopeKeyForLocation()
      || !acceptedCompletionRoute(sent,scope,path) || state.abort || state.userStopped || state.storageFault
      || state.leaseInterrupted || state.scopeSwitching || state.rolloverId || state.rolloverJournal?.id
      || normalizeText(getComposerText()) || manualPasteBlocksComposer() || !isConversationViewCurrent()
      || !isConversationReadyToSubmit() || getNativeStopButton() || getStreamingIndicator()
      || getActiveWorkIndicator() || getActiveDictationControl() || getTranscriptionIndicator()) return null;
    const user=getLatestUserTurn(),assistant=getLatestAssistantTurn();
    const key=getTurnIdentity(user,"user"),owner=user?.closest?.("[data-talvt-turn-state]");
    if(!/^user:(?:id|virtual):/.test(key) || !owner || owner!==assistant?.closest?.("[data-talvt-turn-state]")
      || !getModernTurnEvidence(assistant)?.complete) return null;
    const native=value=>String(value||"").match(/^(user:(?:id:.+|virtual:\d+:[0-9a-f]+)):\d+:[0-9a-f]+$/)?.[1]||"";
    const id=native(key);
    if(!id || id===native(sent.userKeyBefore) || id===native(sent.knownUserKeyBefore)) return null;
    return {scope,path,key,sameNative:id===native(sent.acceptedUserKey),exact:key===sent.acceptedUserKey,
      migrated:sent.scopeKey!==scope || sent.path!==path,
      firstAck:item.kind==="rollover" && item.bootstrapPhase==="ack" && getConversationTurns().filter(t=>t.role==="user").length===1};
  }

  // The atomic draft lease transfer deliberately copies the old queue
  // byte-for-byte. An accepted submission in the destination therefore
  // legitimately retains its original draft scope/path until reconciled.
  // The destination queue itself is bound to the exact conversation.
  function acceptedCompletionRoute(sent,scope,path) {
    return Boolean(sent && isConversationScope(scope)
      && (sent.scopeKey===scope && sent.path===path || draftSubmissionRouteMatches(sent,scope,path)));
  }

  function completedAcceptedSubmissionKey(item) {
    const evidence=acceptedCompletionEvidence(item);
    return evidence?.exact?evidence.key:"";
  }

  // A remounted native user key may have a different text fingerprint.
  // Verify the exact original prompt via the read-only conversation API
  // before rebasing the accepted receipt. Only the sole bootstrap ack may
  // recover across a changed native ID; other prompts require the same ID.
  async function reconcileAcceptedCompletion(item,manual=false) {
    const before=acceptedCompletionEvidence(item),sent=item?.submission;
    if(!before) return "";
    if(before.exact && !before.migrated) return before.key;
    if(!before.exact && !before.sameNative && !before.firstAck) return "";
    const oldKey=sent.acceptedUserKey,oldScope=sent.scopeKey,oldPath=sent.path;
    const unchanged=()=>{
      const now=acceptedCompletionEvidence(item);
      return Boolean(now && item.submission===sent && sent.acceptedUserKey===oldKey
        && sent.scopeKey===oldScope && sent.path===oldPath
        && now.scope===before.scope && now.path===before.path && now.key===before.key
        && (now.exact || now.sameNative || now.firstAck));
    };
    if(!before.exact) {
      const verified=await verifyOriginalPrompt(getLatestUserTurn(),item.text,before.firstAck,manual);
      if(!unchanged()) return "";
      if(!verified) {
        // Explicit Retry must have a usable escape hatch for an already
        // answered sole record-only Start when read-only verification fails.
        // Never ask during unattended recovery and never skip execution.
        if(!manual || !before.firstAck || !window.confirm("The first Start message has a completed response, but its original text could not be verified. Confirm ONLY if this is the correct record-only Start message. ChatQueue will continue with 'hãy thực hiện' after verifying High, without resending Start.")) return "";
      }
    }
    await ensureQueueLeaseBeforeSend(before.scope);
    if(!unchanged()) return "";
    sent.acceptedUserKey=before.key;
    sent.scopeKey=before.scope;
    sent.path=before.path;
    if(!(await storageSet(state,before.scope))) {
      sent.acceptedUserKey=oldKey;sent.scopeKey=oldScope;sent.path=oldPath;
      throw new Error("Extension storage unavailable; accepted completion receipt not saved");
    }
    return completedAcceptedSubmissionKey(item);
  }

  function acceptedResponseRetryCandidate(value,scope,path) {
    const item=value.queue?.[0],sent=item?.submission;
    return Boolean(value.pausedReason==="error" && ["response-watchdog-blocked","completion-timeout","handoff-unverified"].includes(value.lastFailureCode)
      && !value.userStopped && !value.abort && !value.storageFault && !value.rolloverId && !value.rolloverJournal?.id
      && value.scopeKey===scope && item?.status==="awaiting-response" && sent && sent.prepared!==true
      && !sent.watchdogStopAt && /^user:(?:id|virtual):/.test(sent.acceptedUserKey||"")
      && acceptedCompletionRoute(sent,scope,path) && !value.queue.slice(1).some(row=>row.status==="uncertain"));
  }

  async function retryPausedAcceptedResponse() {
    const scope=state.scopeKey,path=location.pathname,item=state.queue[0];
    if(!state.initialized || state.running || state.runPromise || state.scopeSwitching || state.queueStartEditing
      || state.rolloverRecovering || state.scheduledSendActive || queueStartPending()
      || timeoutRolloverReceipt(state,scope,path)
      || !acceptedResponseRetryCandidate(state,scope,path) || !acceptedCompletionEvidence(item)) return;
    const key=JSON.stringify([scope,path,item.id]);
    if(state.acceptedResponseRetry?.key===key && Date.now()<state.acceptedResponseRetry.at) return;
    state.acceptedResponseRetry={key,at:Date.now()+15000};
    // The ordinary manual/automatic retry handler reloads the snapshot and
    // proves completion under the lease. Never change an accepted row to pending.
    await retryAwaitingResponse(false);
  }

  function retryAwaitingDecision(item,ready,key) {
    if (item?.status!=="awaiting-response" || !item.submission) return "blocked";
    if (!ready) return "wait";
    if (key && item.submission.acceptedUserKey===key) return "resume";
    // Legacy receipts lack accepted identity. Only explicit user confirmation
    // may retire one completed attempt; never reset to pending/replay it.
    return "confirm-one";
  }

  async function retryAwaitingResponse(manual=true) {
    const scope=state.scopeKey,initial=state.queue[0];
    if (!getQueueResumeState(state).enabled || scope!==getScopeKeyForLocation() || initial?.status!=="awaiting-response") return;
    state.queueStartEditing=true;
    let acquired=false;
    try {
      await state.pendingPersist;
      if (scope!==getScopeKeyForLocation() || state.scopeKey!==scope || state.storageFault) return;
      const lease=await acquireQueueLease(scope);
      if (!lease.ok) {showToast(leaseFailureMessage(lease),{duration:8000});return;}
      acquired=true;
      const saved=await storageGet(scope);
      if (!saved || state.storageFault || state.scopeKey!==scope || getScopeKeyForLocation()!==scope) return;
      applySavedQueueState(saved);
      const item=state.queue[0];
      if (!effectiveQueuePause(state) || state.rolloverId || item?.id!==initial.id || item.text!==initial.text || item.status!=="awaiting-response" || !item.submission) return;
      if(!state.pausedReason && state.userStopped) state.pausedReason="stopped";
      const ready=()=>!normalizeText(getComposerText()) && isConversationReadyToSubmit() && Boolean(getAssistantCompletionControl());
      if(!manual && timeoutRolloverReceipt(state,scope,location.pathname)) return;
      const completedKey=ready()?await reconcileAcceptedCompletion(item,manual):"";
      if(!manual && timeoutRolloverReceipt(state,scope,location.pathname)) return;
      const verifiedKey=completedKey||acceptedSubmissionKey(item);
      if(!manual && state.lastFailureCode!=="handoff-text-mismatch" && (!completedKey || state.userStopped || state.pausedReason!=="error")) return;
      if(item.bootstrapPhase && (!verifiedKey || verifiedKey!==item.submission.acceptedUserKey)) {
        if(manual) showToast("Bootstrap response identity is not verified. Queue preserved; no step will be skipped.",{duration:8000});return;
      }
      const correctionRequired=item.kind==="rollover" && !item.bootstrapPhase && state.lastFailureCode==="handoff-text-mismatch";
      let originalVerified=false;
      if(correctionRequired) {
        const user=getLatestUserTurn(),key=getTurnIdentity(user,"user"),wanted=item.text;
        if(!/^user:(?:id|virtual):/.test(key) || item.submission.scopeKey!==scope || item.submission.path!==location.pathname) return;
        const sameReceipt=key===item.submission.acceptedUserKey;
        const exact=acceptedPromptTextMatches(user,wanted)||await verifyOriginalPrompt(user,wanted,sameReceipt,manual);
        const unchanged=()=>scope===getScopeKeyForLocation()&&state.scopeKey===scope&&state.queue[0]===item
          &&state.leaseScope===scope&&state.leaseExpiresAt>Date.now()&&!state.storageFault
          &&getTurnIdentity(getLatestUserTurn(),"user")===key&&!normalizeText(getComposerText());
        if(!unchanged()) return;
        if(sameReceipt&&exact) originalVerified=true;
        else {
          if(!manual) return;
          if(!ready() || sameReceipt) {
            showToast("Start message not verified. Wait for completion or send a corrected instruction; queue preserved.",{duration:8000});return;
          }
          const message=exact?"Corrected Start message verified. Continue the remaining queue?"
            :"A newer manual message has completed, but it differs from the saved Start message. Continue ONLY if you have checked this is the correct task. OK skips just the one-shot Start message; every remaining queued message and repeat is preserved. Cancel leaves the queue paused.";
          if(!window.confirm(message)||!unchanged()||!ready()) return;
          if(state.autoStopEnabled===true && hasAutoStopMarker(getLatestAssistantTurn())) markAutoStopReached(state);
          consumeCompletedRepeat(state.queue,item.id);
        }
      }
      const decision=correctionRequired?(originalVerified?"resume":"corrected"):retryAwaitingDecision(item,ready(),completedKey||acceptedSubmissionKey(item));
      if (decision==="blocked") return;
      if (decision==="confirm-one") {
        if(item.bootstrapPhase || !manual) return;
        // An old receipt may point to a response no longer mounted. The user
        // may explicitly confirm exactly one completed repetition, not delete
        // the entire repeat row. Never bypass native readiness checks.
        if (!window.confirm("The first queued message is marked as already sent, but its original response identity cannot be verified. If you have checked that this exact attempt finished, choose OK to count ONE completed send and keep all remaining repetitions. Cancel preserves the entire queue.")) return;
        if (scope!==getScopeKeyForLocation() || !ready() || state.leaseScope!==scope || state.leaseExpiresAt<=Date.now()) return;
        consumeCompletedRepeat(state.queue,item.id);
      }
      if(manual && item.streamRecovery && state.lastFailureCode==="native-retry-exhausted") item.streamRecovery.attempts=0;
      if(state.pausedReason!=="condition-met") {state.pausedReason="";state.lastFailureCode="";state.lastError="";}
      state.userStopped=false;
      state.leaseFailure="";state.leaseFailureCount=0;state.leaseRetryAt=0;
      if (state.leaseRetryTimer) clearTimeout(state.leaseRetryTimer);
      state.leaseRetryTimer=null;
      const result=await sendLeaseMessage({type:"CQS_QUEUE_LEASE_SAVE",scopeKey:scope,token:state.leaseToken,snapshot:serializeQueueState(state,scope)});
      if (!result.ok) {applySavedQueueState(saved);showToast("Retry was not saved; queue preserved.");return;}
      if (originalVerified) showToast("Original Start message verified. Resuming without resending.");
      else if (decision==="corrected") showToast("One-shot Start message resolved. Remaining queue preserved.");
      else if (decision==="confirm-one") showToast("Counted one completed send. All remaining repetitions are preserved.");
      else if (decision==="wait") showToast("Waiting for the submitted response to finish. No message will be sent again.");
    } finally {
      if (acquired) await releaseQueueLease(scope);
      state.queueStartEditing=false;markManagerDirty();renderUi();requestAutoRun();
    }
  }

  // Explicit Retry can resolve a stale pre-click marker only in the original
  // chat, under its live lease, after verifying the prompt was not sent.
  function preparedRetryNeedsReview(item) {
    return item?.status === "prepared" && item.submission?.prepared === true
      && !preparedSubmissionAccepted(item) && !preparedViewMatches(item, true);
  }

  function preparedRetryCanRebase(item) {
    const snapshot = item?.submission;
    if (!preparedRetryNeedsReview(item) || !getComposerInput()
      || snapshot.scopeKey !== getScopeKeyForLocation() || snapshot.path !== location.pathname
      || !isConversationReadyToSubmit()) return false;
    const draft = normalizeText(getComposerText());
    return !draft || composerTextMatches(item.text);
  }

  async function retryStalePrepared() {
    const scope = state.scopeKey;
    if (!getQueueResumeState(state).enabled || scope !== getScopeKeyForLocation()) return;
    const initial = state.queue[0];
    state.queueStartEditing = true;
    let acquired = false;
    try {
      await state.pendingPersist;
      if (scope !== getScopeKeyForLocation() || state.scopeKey !== scope) return;
      const lease = await acquireQueueLease(scope);
      if (!lease.ok) {
        showToast(leaseFailureMessage(lease),{duration:8000});
        return;
      }
      acquired = true;
      const saved = await storageGet(scope);
      if (!saved || state.storageFault || state.scopeKey !== scope || getScopeKeyForLocation() !== scope) return;
      applySavedQueueState(saved);
      const item = state.queue[0];
      if (!effectiveQueuePause(state) || state.rolloverId || state.queue.some(entry => entry!==item && entry.status === "uncertain")
        || !item || item.id !== initial.id || item.text !== initial.text || !["prepared","uncertain"].includes(item.status)) return;
      const first=rolloverFirstPrompt(item);
      if (first) {
        const key=getTurnIdentity(first,"user");
        if(item.bootstrapPhase && !acceptedPromptTextMatches(first,item.text)) {
          showToast("Bootstrap Start message does not match the accepted prompt. Queue preserved.");return;
        }
        if(!acceptedPromptTextMatches(first,item.text) && !window.confirm("The first message in this continuation chat has already been sent. Confirm ONLY if it is the Start new conversation message you sent manually. OK will wait for its response and continue the queue WITHOUT resending it.")) return;
        if(scope!==getScopeKeyForLocation() || rolloverFirstPrompt(item)!==first || getTurnIdentity(first,"user")!==key || state.leaseExpiresAt<=Date.now()) return;
        if(!bindAcceptedHandoff(item,first,scope,location.pathname)) return;
      } else if (item.bootstrapPhase==="execute" && item.status==="uncertain" && preparedSubmissionAccepted({...item,status:"prepared"})) {
        item.status="awaiting-response";item.submission.prepared=false;rememberRolloverAcceptance(item);
      } else if (item.status==="uncertain") {
        showToast("The accepted handoff is not yet visible in this conversation. Wait for ChatGPT to load the first message, then Retry. Queue preserved.");
        return;
      } else if (preparedSubmissionAccepted(item)) {
        item.status = "awaiting-response";
        item.submission.prepared = false;
        rememberRolloverAcceptance(item);
      } else if (preparedRetryNeedsReview(item)) {
        if (item.status==="uncertain" || !preparedRetryCanRebase(item)) {
          showToast("Cannot retry safely: wait for the current response, stay in the original chat, and preserve or remove any unrelated draft.");
          return;
        }
        if (!window.confirm(tr("先確認此佇列訊息尚未送出。確定後將重新準備並繼續，現有佇列不會清除。", "The prepared message belongs to an older chat state. Check that it has NOT already been sent. Retry this message in the current chat? Your queue will be preserved."))) return;
        if (!preparedRetryCanRebase(item)) return;
        const snapshot = makeSubmissionSnapshot();
        if (normalizeText(getComposerText())) {
          snapshot.prepared = true;
          item.submission = snapshot;
        } else {
          item.status = "pending";
          item.submission = null;
        }
      } else if (normalizeText(getComposerText()) && !ownsPreparedComposer(item)) {
        showToast("The draft does not match the queued handoff. Preserve or correct the draft before Retry.");return;
      }
      state.pausedReason = "";
      state.lastFailureCode = "";
      state.lastError = "";
      state.userStopped = false;
      state.leaseRetryAt = 0;
      state.leaseFailure = "";
      state.leaseFailureCount = 0;
      if (state.leaseRetryTimer) clearTimeout(state.leaseRetryTimer);
      state.leaseRetryTimer = null;
      const result = await sendLeaseMessage({type:"CQS_QUEUE_LEASE_SAVE",scopeKey:scope,token:state.leaseToken,snapshot:serializeQueueState(state,scope)});
      if (!result.ok) {
        applySavedQueueState(saved);
        showToast("Retry was not saved; queue preserved.");
      }
    } finally {
      if (acquired) await releaseQueueLease(scope);
      state.queueStartEditing = false;
      markManagerDirty();
      renderUi();
      requestAutoRun();
    }
  }

  // A newly accepted prompt may render line breaks differently from the
  // composer. Check the native message body, not its action buttons.
  let originalPromptProof=null, originalPromptProbe=null;

  function hasOriginalPromptProof(user,text) {
    const p=originalPromptProof;
    return Boolean(p && user && p.path===location.pathname && p.scope===getScopeKeyForLocation()
      && p.text===String(text||"") && user===getLatestUserTurn() && p.key===getTurnIdentity(user,"user")
      && p.count===getConversationTurns().filter(turn=>turn.role==="user").length);
  }

  async function verifyOriginalPrompt(user,text,firstOnly=true,manual=false,ownedDraft=null) {
    if(!user || !String(text||"").trim()) return false;
    const scope=getScopeKeyForLocation(),path=location.pathname,key=getTurnIdentity(user,"user");
    const count=getConversationTurns().filter(turn=>turn.role==="user").length;
    const current=()=>scope===getScopeKeyForLocation()&&path===location.pathname
      && getTurnIdentity(getLatestUserTurn(),"user")===key
      && getConversationTurns().filter(turn=>turn.role==="user").length===count
      && (!normalizeText(getComposerText()) || (typeof ownedDraft==="function" && ownedDraft()));
    if(!isConversationScope(scope)||!/^user:(?:id|virtual):/.test(key)||!count||(firstOnly&&count!==1)||!current()) return false;
    if(hasOriginalPromptProof(user,text)) return true;
    if(originalPromptProbe?.pending) return false;
    if(!manual&&originalPromptProbe?.scope===scope&&originalPromptProbe.key===key&&originalPromptProbe.text===text
      &&Date.now()-originalPromptProbe.at<15000) return false;
    const probe={scope,key,text,at:Date.now(),pending:true};
    originalPromptProbe=probe;
    try {
      const api=window.__CQS_CONVERSATION_API__;
      if(typeof api?.verifyOriginalUserPrompt!=="function") return false;
      if(!await api.verifyOriginalUserPrompt(scope.slice("conversation:".length),text,firstOnly)||!current()) return false;
      originalPromptProof={scope,path,key,count,text:String(text||"")};
      return true;
    } catch (_) {return false;}
    finally {probe.pending=false;probe.at=Date.now();}
  }

  function acceptedPromptTextMatches(user,text) {
    return hasOriginalPromptProof(user,text)||acceptedPromptTextEvidence(user,text).matched;
  }

  // Scope comparison to the native accepted user turn. Do not treat
  // whitespace-stripped equality or a cleared editor as acceptance.
  function acceptedPromptTextEvidence(user,text) {
    const expected=normalizeText(text);
    const result={matched:false,method:"none",expectedLength:expected.length,candidateLengths:[]};
    if(!user||!expected) return result;
    const selectors=[
      "[data-markdown-text-style='user-message']",
      "[data-markdown-text-tone='user-message']",
      "[data-user-message-bubble]",
      "[data-message-author-role='user']",
      "[data-message-role='user']",
      "[data-author-role='user']",
      "[data-markdown-copy='include']"
    ];
    const seen=new Set(),candidates=[];
    for(const selector of selectors) {
      const matches=user.querySelectorAll?[...user.querySelectorAll(selector)]:[user.querySelector?.(selector)].filter(Boolean);
      if(user.matches?.(selector)) matches.unshift(user);
      if(matches.length!==1) continue;
      const body=matches[0];
      if(!body||seen.has(body)||body.closest?.("[data-markdown-copy='exclude'],[hidden],[aria-hidden='true'],[inert]")) continue;
      seen.add(body);candidates.push({body,method:"message-body"});
    }
    if(!seen.has(user)) candidates.push({body:user,method:"user-wrapper"});
    for(const {body,method} of candidates) {
      const readings=[["rendered",body.innerText],["raw",body.textContent]];
      if(typeof plainEditorText==="function") readings.push(["structured",plainEditorText(body)]);
      // Remove only explicit native action regions from a detached clone.
      if(body.cloneNode && body.querySelector?.("[data-markdown-copy='exclude'],[data-message-actions]")) {
        const clone=body.cloneNode(true);
        for(const node of clone.querySelectorAll("[data-markdown-copy='exclude'],[data-message-actions]")) node.remove();
        readings.push(["without-actions-raw",clone.textContent]);
        if(typeof plainEditorText==="function") readings.push(["without-actions-structured",plainEditorText(clone)]);
      }
      for(const [kind,value] of readings) {
        const actual=normalizeText(value);
        if(result.candidateLengths.length<32) result.candidateLengths.push(actual.length);
        if(actual===expected) {result.matched=true;result.method=method+"-"+kind;return result;}
      }
    }
    return result;
  }

  // For the first handoff, the journal/snapshot identifies the original
  // empty project draft. Require one native accepted user turn in the
  // same project and never infer acceptance just because the editor cleared.
  function rolloverFirstPrompt(item,marker=typeof state!=="undefined"?state.rolloverDraft:null) {
    if (item?.bootstrapPhase==="execute" || item?.kind!=="rollover" || !item.id?.startsWith("rollover-") || normalizeText(getComposerText())) return null;
    const snapshot=item.submission;
    const path=location.pathname,project=projectFromConversationPath(path)||(isStandaloneConversationPath(path)?"standalone":"");
    if (!project) return null;
    const fromSnapshot=snapshot?.prepared===true && isDraftScope(snapshot.scopeKey)
      && !snapshot.userKeyBefore && !snapshot.userCountBefore && isVerifiedProjectDraft(snapshot.path,project);
    const fromMarker=marker?.id && item.id==="rollover-"+marker.id
      && validRolloverJournal(marker) && (marker.project==="standalone"?project==="standalone":sameProject(marker.project,project)) && path!==marker.sourcePath;
    if (!fromSnapshot && !fromMarker) return null;
    const users=getConversationTurns().filter(turn=>turn.role==="user");
    if (users.length!==1) return null;
    const user=users[0].node,key=getTurnIdentity(user,"user");
    return /^user:(?:id|virtual):/.test(key) ? user : null;
  }

  function bindAcceptedHandoff(item,user,scope,path) {
    const key=getTurnIdentity(user,"user");
    if(item?.kind!=="rollover" || !isConversationScope(scope) || !/^user:(?:id|virtual):/.test(key) || rolloverFirstPrompt(item)!==user) return false;
    item.status="awaiting-response";
    item.submission={...(item.submission||{}),scopeKey:scope,path,prepared:false,
      userKeyBefore:"",knownUserKeyBefore:"",userCountBefore:0,assistantCountBefore:0,
      assistantSignatureBefore:"",acceptedUserKey:key};
    if(typeof state!=="undefined" && state.rolloverDraft?.id) state.rolloverDraft={...state.rolloverDraft,acceptedUserKey:key};
    return true;
  }

  function preparedSubmissionAccepted(item) {
    const snapshot=item?.submission;
    if (!["prepared","uncertain"].includes(item?.status) || snapshot?.prepared!==true || normalizeText(getComposerText())) return false;
    if (item.kind==="rollover" && rolloverFirstPrompt(item) && acceptedPromptTextMatches(rolloverFirstPrompt(item),item.text)) return true;
    if (item.status!=="prepared") return false;
    const current=getScopeKeyForLocation();
    const migrated=isDraftScope(snapshot.scopeKey) && isConversationScope(current)
      && (snapshot.path==="/"?isStandaloneConversationPath(location.pathname):sameProject(projectSegment(snapshot.path),projectFromConversationPath(location.pathname)));
    if (current!==snapshot.scopeKey && !migrated) return false;
    if (current===snapshot.scopeKey && location.pathname!==snapshot.path) return false;
    const user=getLatestUserTurn();
    if (!user || !(user.closest?.("[data-accepted-prompt-id]") || user.getAttribute?.("data-message-id")
      || user.querySelector?.("[data-message-id]"))) return false;
    const key=getTurnIdentity(user,"user");
    // A changed text hash on the SAME native prompt is not a new submission.
    const nativeKey = (value) => String(value || "").match(/^(user:(?:id:.+|virtual:\d+:[0-9a-f]+)):\d+:[0-9a-f]+$/)?.[1] || "";
    const beforeNative = nativeKey(snapshot.userKeyBefore);
    return Boolean(key && key!==snapshot.userKeyBefore
      && !(beforeNative && beforeNative === nativeKey(key))
      && acceptedPromptTextMatches(user,item.text));
  }

  function makeSubmissionSnapshot() {
    const counts = getConversationCounts();
    const userKey = getTurnIdentity(getLatestUserTurn(), "user");
    return {
      userCountBefore: counts.user,
      assistantCountBefore: counts.assistant,
      // The DOM key guards the final click; the known key survives virtualization
      // and identifies which user must change before this submission can finish.
      userKeyBefore: userKey,
      knownUserKeyBefore: state.responseMonitor.lastUserKey || userKey,
      assistantSignatureBefore: getLastAssistantSignature(),
      scopeKey: getScopeKeyForLocation(),
      submittedAt: Date.now(),
      path: location.pathname,
    };
  }

  function assertReadyForSubmission(snapshot, expectedText, item=null) {
    if (manualPasteBlocksComposer()) throw new Error(manualAttachmentGuardMessage);
    throwIfConversationLimit();
    if (state.storageFault) throw new Error("Extension storage unavailable; submission blocked");
    throwIfAborted();
    if (getScopeKeyForLocation() !== snapshot.scopeKey
      || location.pathname !== snapshot.path
      || getTurnIdentity(getLatestUserTurn(), "user") !== snapshot.userKeyBefore
      || !preparedAssistantMatches(snapshot, snapshot.prepared === true)
      || !(item?.responseRetry?responseRetryReady(item):isConversationReadyToSubmit())) {
      throw new Error(tr("ChatGPT 的工作狀態已改變，尚未送出這則訊息。佇列已暫停，請等目前回覆完成後再繼續。", "ChatGPT's work state changed before submission. This message was not sent. The queue is paused; wait for the current response to finish before continuing."));
    }
    if (item?.bootstrapPhase ? !bootstrapReasoningReady(item) : !reasoningReady()) throw new Error("High reasoning effort could not be confirmed; queue and draft preserved.");
    if (!composerTextMatches(expectedText)) {
      throw new Error(tr("輸入框內容在送出前已改變，為避免誤送，已保留目前文字並暫停佇列。", "The composer changed before submission. Its current text was preserved and the queue was paused to avoid sending the wrong message."));
    }
  }

  function isSubmissionConfirmed(snapshot) {
    const counts = getConversationCounts();
    const currentText = normalizeText(getComposerText());
    const inputCleared = !currentText;
    const userKey = getTurnIdentity(getLatestUserTurn(), "user");
    const userTurnAdded = Boolean(userKey && userKey !== snapshot.userKeyBefore)
      || counts.user > snapshot.userCountBefore;
    return inputCleared || userTurnAdded;
  }

  function dispatchEnterFallback(input) {
    const options = {
      key: "Enter",
      code: "Enter",
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true,
    };
    input.dispatchEvent(new KeyboardEvent("keydown", options));
    input.dispatchEvent(new KeyboardEvent("keypress", options));
    input.dispatchEvent(new KeyboardEvent("keyup", options));
  }

  async function waitForSubmissionConfirmed(snapshot, expectedText, input) {
    const firstTryStart = Date.now();
    while (Date.now() - firstTryStart < 5000) {
      throwIfConversationLimit();
      if (isSubmissionConfirmed(snapshot)) return;
      await wait(250);
    }

    // A queue submission with a durable sending marker has already attempted
    // one click. Do not issue a second Enter while acknowledgement is delayed.
    if (snapshot.prepared!==true && normalizeText(getComposerText()) === normalizeText(expectedText)) {
      await ensureQueueLeaseBeforeSend(snapshot.scopeKey);
      assertReadyForSubmission(snapshot, expectedText);
      dispatchEnterFallback(input);
    }

    const fallbackStart = Date.now();
    while (Date.now() - fallbackStart < 7000) {
      throwIfConversationLimit();
      if (isSubmissionConfirmed(snapshot)) return;
      await wait(250);
    }

    throw new Error(tr("訊息沒有成功送出，已保留在佇列中。請確認 ChatGPT 送出按鈕可用後再重試。", "The message was not sent and remains in the queue. Make sure ChatGPT's send button is available, then retry."));
  }

  // The URL can change immediately after the first accepted prompt, before
  // the asynchronous scope observer commits the new queue/lease. Do not
  // interpret that short interval as a user Stop or send another prompt.
  // A positively terminal first handoff with an unverified receipt is
  // not ongoing model work. Preserve the draft for same-tab recovery.
  function completedHandoffNeedsScopeReview(value,target,submission) {
    const head=value.queue?.[0],marker=value.rolloverDraft;
    if(value.scopeSwitching||value.leaseTransferInFlight||value.storageFault||value.leaseInterrupted||value.userStopped
      ||value.draftMigrationStage!=="waiting-accepted-prompt"||head?.kind!=="rollover"||head.status!=="awaiting-response"
      ||head.submission!==submission||!marker?.id||head.id!=="rollover-"+marker.id
      ||!draftSubmissionRouteMatches(submission,target)||acceptedSubmissionKey(head)) return false;
    const user=rolloverFirstPrompt(head,marker),assistant=getLatestAssistantTurn();
    const owner=user?.closest?.("[data-talvt-turn-state]");
    return Boolean(owner&&owner===assistant?.closest?.("[data-talvt-turn-state]")
      &&isConversationViewCurrent()&&getModernTurnEvidence(assistant)?.complete
      &&!getNativeStopButton()&&!getStreamingIndicator()&&!getActiveWorkIndicator()
      &&!getActiveDictationControl()&&!getTranscriptionIndicator()&&!findErrorRetryButton());
  }

  async function waitForActiveResponseScope(submission) {
    const source=state.activeRunScope;
    if (!source||getScopeKeyForLocation()===source) return true;
    const target=getScopeKeyForLocation();
    if (!draftSubmissionRouteMatches(submission,target)||!isDraftScope(source)) {
      if (!state.userStopped) state.runStopCause="state-changed";
      state.abort=true;
      return false;
    }
    state.draftMigrationStage="waiting-scope-transfer";
    reportQueueWait("scope-migration-wait","after-send");
    // Background tabs can sleep longer than any wall-clock deadline.
    // Migration completion and explicit failure, not elapsed time, decide
    // the outcome. Keep the already-submitted receipt and never send here.
    let terminalReviewTicks=0;
    while(true) {
      if(state.abort||state.userStopped||state.storageFault||state.leaseInterrupted||state.rolloverJournal?.id) return false;
      if(getScopeKeyForLocation()!==target
        || ![source,target].includes(state.activeRunScope)
        || ![source,target].includes(state.scopeKey)) {
        state.draftMigrationStage="scope-transfer-unconfirmed";
        state.runStopCause="state-changed";
        state.abort=true;
        return false;
      }
      if(state.activeRunScope===target&&state.scopeKey===target&&state.leaseScope===target&&!state.scopeSwitching&&!state.leaseTransferInFlight) return true;
      if(Number(submission?.submittedAt)>0 && Date.now()-submission.submittedAt>=HARD_QUEUE_TIMEOUT_MS) {
        // If the migration just committed, route the expired attempt through
        // the new scope. Otherwise preserve the unverified draft receipt.
        if(timeoutRolloverReceipt(state,target,location.pathname)) throw new QueueHardTimeoutError();
        throw new Error("Response watchdog: 30-minute deadline reached before scope transfer was verified");
      }
      if(completedHandoffNeedsScopeReview(state,target,submission)) {
        if(typeof verifyOriginalPrompt==="function") {
          const head=state.queue[0],user=getLatestUserTurn();
          if(await verifyOriginalPrompt(user,head.text,true)) {
            if(state.abort||state.userStopped||state.storageFault||state.leaseInterrupted) return false;
            terminalReviewTicks=0;
            await switchQueueScopeIfNeeded();
            continue;
          }
        }
        if(++terminalReviewTicks>=3) {
          state.draftMigrationStage="completed-handoff-needs-review";
          state.runStopCause="scope-acceptance-unverified";
          captureQueueDiagnostic("scope-review-required","scope-acceptance-unverified","after-send");
          state.abort=true;
          return false;
        }
      } else terminalReviewTicks=0;
      if(!state.scopeSwitching&&!state.leaseTransferInFlight) void switchQueueScopeIfNeeded();
      await wait(150);
    }
  }

  // A missing response is not a failed submission. Reload the confirmed
  // conversation only, never replay a prompt or retire its repetition.
  function missingResponseRecoveryEvidence(submission) {
    const head=state.queue[0],scope=state.scopeKey;
    if (!submission?.acceptedUserKey || head?.submission!==submission || head.status!=="awaiting-response"
      || !isConversationScope(scope) || !nativeRetryOwnsQueue({userKey:submission.acceptedUserKey})
      || state.rolloverJournal?.id || state.leaseTransferInFlight || state.queueStartEditing
      || state.scheduledSendActive || state.queueMessageEditor || state.schedulePanelOpen
      || state.dictationFinalizing || !isConversationViewCurrent() || document.readyState!=="complete"
      || navigator.onLine===false || manualPasteBlocksComposer() || isWorkComposer(getComposerInput())
      || getComposerWaitReason() || findConversationLimitNotice() || findErrorRetryButton()
      || getLatestConversationRole()!=="user" || getCurrentWorkCompletion()
      || acceptedSubmissionKey(head)!==submission.acceptedUserKey) return null;
    // A stable native terminal turn with the exact accepted user message
    // and no final response is required. Never reload a running Work task,
    // a merely slow response, or a page with an unrelated active dialog.
    const user=getLatestUserTurn(),owner=user?.closest("[data-talvt-turn-state]");
    const transcript=owner?.closest("[data-rail-chat-transcript]");
    if(!owner || !transcript || !/^(?:complete|failed|error|interrupted)$/.test(owner.getAttribute("data-talvt-turn-state")||"")
      || [...transcript.querySelectorAll("[data-talvt-turn-state]")].filter(n=>isVisible(n)&&!isCqsUi(n)).at(-1)!==owner
      || [...owner.querySelectorAll("[data-final-response][data-chatgpt-assistant-response]")].some(n=>isVisible(n)&&!isCqsUi(n))
      || [...document.querySelectorAll("[role='dialog'],[role='alertdialog'],[aria-modal='true']")].some(n=>isVisible(n)&&!isCqsUi(n))) return null;
    return {scope,path:location.pathname,key:submission.acceptedUserKey};
  }

  function missingResponseRecoveryDecision(observation,evidence,submission,now) {
    if(!evidence) return "reset";
    if(!observation || observation.scope!==evidence.scope || observation.path!==evidence.path || observation.key!==evidence.key) return "observe";
    const delay=Number(submission.missingResponseReloads)>=2?2500:60000;
    return observation.ticks>=3 && now-observation.since>=delay ? "resend":"wait";
  }

  // Only the active owner of this exact accepted prompt may stop or retry.
  // The deadline is based on the persisted attempt timestamp, not a timer
  // reset by reloads, native Retry or streamed output.
  function responseWatchdogDue(submission,now=Date.now()) {
    return Number(submission?.submittedAt)>0 && now-Number(submission.submittedAt)>=1800000;
  }

  function responseWatchdogOwner(submission) {
    const head=state.queue[0],scope=state.scopeKey;
    return Boolean(head?.submission===submission && submission?.acceptedUserKey
      && isConversationScope(scope) && nativeRetryOwnsQueue({userKey:submission.acceptedUserKey})
      && !state.rolloverJournal?.id && !state.leaseTransferInFlight && !state.queueStartEditing
      && !state.scheduledSendActive && !state.queueMessageEditor && !state.schedulePanelOpen && !state.dictationFinalizing
      && isConversationViewCurrent() && document.readyState==="complete" && navigator.onLine!==false
      && !manualPasteBlocksComposer() && !findConversationLimitNotice()
      && !getActiveDictationControl() && !getTranscriptionIndicator()
      && acceptedSubmissionKey(head)===submission.acceptedUserKey
      && ![...document.querySelectorAll("[role='dialog'],[role='alertdialog'],[aria-modal='true']")].some(n=>isVisible(n)&&!isCqsUi(n)));
  }

  function responseRetryIdle() {
    const input=getComposerInput();
    return Boolean(input && isVisible(input) && !input.disabled && !input.readOnly
      && !input.closest("[aria-disabled='true'], fieldset[disabled], [inert]")
      && !getNativeStopButton() && !getStreamingIndicator() && !getActiveWorkIndicator()
      && !getActiveDictationControl() && !getTranscriptionIndicator() && !isWorkComposer(input)
      && hasStrongIdleComposerControl() && !manualPasteBlocksComposer());
  }

  const STREAM_RECOVERY_TEXT="bị lỗi, hãy thử lại";
  const STREAM_RECOVERY_MAX=5;
  function observeStreamError(previous,evidence,now=Date.now()) {
    const same=previous && previous.userKey===evidence.userKey && previous.alert===evidence.errorNode;
    const record=same?previous:{userKey:evidence.userKey,alert:evidence.errorNode,since:now};
    return {record,ready:Boolean(same && now-record.since>=2500)};
  }

  function streamRecoveryRequiresManual(item) {
    return Boolean(item && (item.bootstrapPhase || item.kind==="rollover" || item.kind==="handoff" || isWorkComposer(getComposerInput())));
  }

  function streamRecoveryEligible(item,evidence) {
    if(!evidence?.streamAlert || !/^user:(?:id|virtual):/.test(evidence.userKey||"") || !item || state.queue[0]!==item || item.bootstrapPhase
      || timeoutRolloverReceipt(state,state.scopeKey,location.pathname)
      || item.kind==="rollover" || item.kind==="handoff" || state.autoRetryDisabled
      || !state.running || state.abort || state.userStopped || state.storageFault || state.pausedReason
      || state.leaseInterrupted || state.scopeSwitching || state.rolloverId || state.rolloverJournal?.id
      || state.scheduledSendActive || state.leaseTransferInFlight || state.queueStartEditing
      || !isConversationScope(state.scopeKey) || state.activeRunScope!==state.scopeKey
      || state.leaseScope!==state.scopeKey || !state.leaseToken || state.leaseExpiresAt<=Date.now()
      || state.scopeKey!==getScopeKeyForLocation() || navigator.onLine===false
      || !isConversationViewCurrent() || findConversationLimitNotice() || normalizeText(getComposerText())
      || getTurnIdentity(getLatestUserTurn(),"user")!==evidence.userKey
      || evidence.modern?.getAttribute("data-talvt-turn-state")==="complete"
      || nativeRetryHardBlocked(evidence) || !responseRetryIdle()
      || [...document.querySelectorAll("[role='dialog'],[role='alertdialog'],[aria-modal='true']")].some(n=>isVisible(n)&&!isCqsUi(n))) return false;
    if(item.status==="awaiting-response")
      return Boolean(item.submission?.acceptedUserKey===evidence.userKey && !item.submission.watchdogStopAt
        && acceptedCompletionRoute(item.submission,state.scopeKey,location.pathname));
    return ["pending","waiting"].includes(item.status) && !item.submission && !item.responseRetry && !item.streamRecovery;
  }

  async function stageStreamRecovery(item,evidence) {
    if(!streamRecoveryEligible(item,evidence)) return false;
    const prior=item.streamRecovery,scope=state.scopeKey,path=location.pathname,signature=getLastAssistantSignature();
    if(prior?.attempts>=STREAM_RECOVERY_MAX) throw new Error("Native response Retry exhausted; stream recovery limit reached; queue preserved.");
    const beforeSend=prior?prior.beforeSend:item.status!=="awaiting-response";
    const originalText=prior?prior.originalText:item.text;
    const previousSubmission=item.submission?{...item.submission}:null;
    const originalSubmission=prior?prior.originalSubmission:previousSubmission;
    await ensureQueueLeaseBeforeSend(scope);
    const current=findErrorRetryEvidence();
    if(!current?.streamAlert || current.errorNode!==evidence.errorNode || current.userKey!==evidence.userKey
      || !streamRecoveryEligible(item,current) || location.pathname!==path || getLastAssistantSignature()!==signature) return false;
    const backup={...item};
    item.streamRecovery={originalText,beforeSend,originalSubmission,attempts:(prior?.attempts||0)+1};
    item.text=STREAM_RECOVERY_TEXT;
    item.responseRetry={scope,path,userKey:evidence.userKey,assistantSignature:signature,previousSubmission,previousWasRecovery:Boolean(prior),reason:"stream-recovery",at:Date.now()};
    item.status="pending";item.submission=null;
    if(!(await storageSet(state,scope))) {
      Object.assign(item,backup);
      if(!backup.streamRecovery) delete item.streamRecovery;
      if(!backup.responseRetry) delete item.responseRetry;
      throw new Error("Extension storage unavailable; stream recovery blocked");
    }
    markManagerDirty();renderUi();
    captureQueueDiagnostic("stream-recovery-staged","native-response-error",beforeSend?"before-send":"after-send");
    showToast("ChatGPT stream error: sending a recovery message; queue preserved.",{duration:5000});
    return true;
  }

  function responseRetryReady(item) {
    const retry=item?.responseRetry;
    if(!retry || state.queue[0]!==item || !state.running || state.abort || state.userStopped || state.storageFault
      || state.leaseInterrupted || state.scopeSwitching || state.rolloverId || state.rolloverJournal?.id
      || state.scheduledSendActive || state.leaseTransferInFlight || state.scopeKey!==retry.scope
      || state.activeRunScope!==retry.scope || state.leaseScope!==retry.scope || !state.leaseToken
      || state.leaseExpiresAt<=Date.now() || getScopeKeyForLocation()!==retry.scope || location.pathname!==retry.path
      || navigator.onLine===false || !isConversationViewCurrent() || findConversationLimitNotice()
      || getTurnIdentity(getLatestUserTurn(),"user")!==retry.userKey
      || (retry.reason!=="stream-recovery" && !acceptedPromptTextMatches(getLatestUserTurn(),item.text))
      || getLastAssistantSignature()!==retry.assistantSignature || !responseRetryIdle()
      || [...document.querySelectorAll("[role='dialog'],[role='alertdialog'],[aria-modal='true']")].some(n=>isVisible(n)&&!isCqsUi(n))) return false;
    if(retry.reason==="stream-recovery") {
      const evidence=findErrorRetryEvidence();
      if(!item.streamRecovery || item.text!==STREAM_RECOVERY_TEXT || !evidence?.streamAlert
        || evidence.userKey!==retry.userKey || nativeRetryHardBlocked(evidence)
        || evidence.modern?.getAttribute("data-talvt-turn-state")==="complete") return false;
    }
    // After Stop, a partial response can legitimately have a completion
    // control. Otherwise do not replay once a real response has appeared.
    if(!retry.stopped && getAssistantCompletionControl()) return false;
    return !normalizeText(getComposerText()) || (["prepared","sending"].includes(item.status) && composerTextMatches(item.text));
  }

  async function stageResponseResend(submission,reason) {
    if(!responseWatchdogOwner(submission) || !responseRetryIdle()) return false;
    const item=state.queue[0],scope=state.scopeKey,path=location.pathname;
    const signature=getLastAssistantSignature(),stopped=Boolean(submission.watchdogStopAt);
    if(!stopped && getAssistantCompletionControl()) return false;
    const eligible=()=>responseWatchdogOwner(submission) && responseRetryIdle() && location.pathname===path
      && getLastAssistantSignature()===signature && (stopped || !getAssistantCompletionControl())
      && (reason!=="missing-response" || Boolean(missingResponseRecoveryEvidence(submission)))
      && (reason!=="native-retry-exhausted" || Boolean(findErrorRetryEvidence() && autoRetry.exhausted));
    await ensureQueueLeaseBeforeSend(scope);
    if(!eligible()) return false;
    // Keep an exact durable receipt of the old attempt until the next Send.
    // No Repeat counter is consumed, and no other row is inserted.
    item.responseRetry={scope,path,userKey:submission.acceptedUserKey,assistantSignature:signature,stopped,
      previousSubmission:{...submission},reason,at:Date.now()};
    item.status="pending";
    item.submission=null;
    if(!(await storageSet(state,scope))) throw new Error("Extension storage unavailable; response watchdog resend blocked");
    captureQueueDiagnostic("response-watchdog-resend","response-watchdog-resend","after-send");
    showToast("ChatGPT response missing or timed out. Retrying the same queued prompt; remaining repeats unchanged.",{duration:5000});
    return true;
  }

  async function handleResponseDeadline(submission) {
    // Compatibility entry point for the watchdog: never Stop/resend in
    // the expired conversation. The run-level catch stages a new chat.
    throw new QueueHardTimeoutError();
  }

  async function waitForResponseFinished(submission, timeoutMs = Infinity) {
    const start = Date.now();
    let stableIdleTicks = 0;
    let assistantProgressSeen = false;
    let lastSignature = getLastAssistantSignature();
    let streamObservation=null;
    // Old receipts without a timestamp get one durable deadline on resume.
    if(submission && !(Number(submission.submittedAt)>0) && state.queue?.[0]?.submission===submission) {
      submission.submittedAt=start;
      if(!(await storageSet(state))) throw new Error("Extension storage unavailable; response watchdog blocked");
    }

    while (Date.now() - start < timeoutMs) {
      if (state.activeRunScope && getScopeKeyForLocation() !== state.activeRunScope) {
        if (!(await waitForActiveResponseScope(submission))) return false;
      }
      if(runningLeaseExpired(state)) markLeaseInterrupted(state.leaseFailure||"lease-lost");
      if (state.abort || state.rolloverJournal?.id) return false;
      if (state.storageFault) throw new Error("Extension storage unavailable; queue paused");
      throwIfQueueHardTimeout();
      throwIfConversationLimit();

      responseMonitorTick();
      const counts = getConversationCounts();
      const signature = getLastAssistantSignature();
      const signatureChanged = Boolean(signature && signature !== lastSignature);
      const assistantAdded = counts.assistant > (submission?.assistantCountBefore || 0);
      const differsFromBefore = Boolean(submission?.assistantSignatureBefore
        && signature && signature !== submission.assistantSignatureBefore);
      const userKeyBefore = typeof submission?.knownUserKeyBefore === "string"
        ? submission.knownUserKeyBefore : submission?.userKeyBefore;
      const hasUserIdentity = typeof userKeyBefore === "string";
      const newUserObserved = hasUserIdentity
        ? Boolean(state.responseMonitor.lastUserKey && state.responseMonitor.lastUserKey !== userKeyBefore)
        : counts.user > (submission?.userCountBefore || 0);
      // Work completion must belong to a newly accepted prompt, not a
      // previously completed task that happened to remain in the viewport.
      const work = getCurrentWorkCompletion();
      const newWorkCompleted = Boolean(work && hasUserIdentity
        && getTurnIdentity(work.user, "user") !== userKeyBefore
        && getTurnIdentity(work.user, "user") === state.responseMonitor.lastUserKey);
      const acceptedCurrent=Boolean(submission?.acceptedUserKey && submission.acceptedUserKey===getTurnIdentity(getLatestUserTurn(),"user")
        && submission.acceptedUserKey===state.responseMonitor.lastUserKey);
      if (submission?.acceptedUserKey && !acceptedCurrent) assistantProgressSeen=false;
      else if ((newUserObserved && (assistantAdded || differsFromBefore || signatureChanged || newWorkCompleted))
        || (acceptedCurrent && getAssistantCompletionControl())) assistantProgressSeen = true;
      if (signature !== lastSignature) {
        lastSignature = signature;
        stableIdleTicks = 0;
      }

      const reason = getConversationWaitReason();
      // A durable accepted receipt and its own terminal response take
      // precedence over the 30-minute timeout, even if DOM text drifted.
      const completedKey=!reason && !submission?.watchdogStopAt && state.queue?.[0]?.submission===submission
        ?await reconcileAcceptedCompletion(state.queue[0]):"";
      throwIfQueueHardTimeout();
      if(completedKey) {
        notifyResponseCompleted();
        return true;
      }
      const stream=(reason==="native-response-error" || reason==="native-retry-exhausted")?findErrorRetryEvidence():null;
      if(stream?.streamAlert && !submission?.watchdogStopAt) {
        if(!nativeRetryHardBlocked(stream)) {
          const observation=observeStreamError(streamObservation,stream);
          streamObservation=observation.record;
          if(observation.ready) {
            if(streamRecoveryEligible(state.queue[0],stream) && await stageStreamRecovery(state.queue[0],stream)) return "resend";
            if(streamRecoveryRequiresManual(state.queue[0]))
              throw new Error("Response watchdog: stream recovery requires manual review of the Start or Work prompt; queue preserved.");
          }
        } else streamObservation=null;
        throwIfQueueHardTimeout();
        reportQueueWait("native-response-error","after-send");
        await wait(650);
        continue;
      }
      streamObservation=null;
      if (!responseWatchdogDue(submission) && !submission?.watchdogStopAt && (reason==="native-response-error" || reason==="native-retry-exhausted")) {
        autoRetryOnError();
        // Native Retry remains preferred; the watchdog can resend once
        // its budget is exhausted and the owned turn is idle.
      }
      reportQueueWait(reason || (!assistantProgressSeen ? "assistant-progress-not-observed" : !getAssistantCompletionControl() ? "completion-control-missing" : ""), "after-send");
      if(reason==="conversation-view-not-current" && !responseWatchdogDue(submission)) {
        recoverQueueTailView();
        void maybeReloadStaleQueueTail(submission);
      }
      // Real completion takes precedence over a deadline, unless we
      // explicitly stopped this attempt (its partial output is not success).
      throwIfQueueHardTimeout();
      if (!submission?.watchdogStopAt && assistantProgressSeen && !reason && getAssistantCompletionControl()) {
        stableIdleTicks += 1;
        if (stableIdleTicks >= 3) {
          notifyResponseCompleted();
          return true;
        }
      } else {
        stableIdleTicks = 0;
      }

      // Hard deadline supersedes old-chat Stop/Retry.
      throwIfQueueHardTimeout();
      // Native Retry may recover before the deadline; do not stage another
      // Send in the same chat for missing/failed responses. That would reset
      // submittedAt and could postpone the hard deadline forever.
      renderUi();
      await waitForQueuePoll();
    }
    throw new Error(tr("尚未確認 ChatGPT 回覆完成，佇列已暫停並保留已送出狀態。確認完成後可再繼續。", "ChatGPT response completion could not be confirmed. The queue is paused and the submitted state was preserved. Continue after confirming completion."));
  }

  async function sendScheduledText(payload) {
    const text = String(payload?.text || "").trim();
    const scopeKey = String(payload?.scopeKey || "").trim();
    if (!text || !scopeKey) {
      return { ok: false, message: tr("定時訊息內容或聊天室資訊不完整。", "The scheduled message or conversation information is incomplete.") };
    }

    const initialized = await waitFor(() => state.initialized, 10000, tr("訊息佇列尚未完成載入。", "The queue extension has not finished loading."), 100).catch(() => null);
    if (!initialized) return { ok: false, message: tr("ChatGPT 分頁尚未完成載入。", "The ChatGPT tab has not finished loading.") };

    await switchQueueScopeIfNeeded();
    if (getScopeKeyForLocation() !== scopeKey || state.scopeKey !== scopeKey) {
      return { ok: false, message: tr("目標分頁已切換到其他聊天室，為避免誤送已取消本次發送。", "The target tab switched to another conversation, so the scheduled send was canceled to prevent a mis-send.") };
    }
    if (state.running || state.scheduledSendActive || state.rolloverId || state.rolloverRecovering || state.rolloverJournal?.id || state.queue.some(item=>item.bootstrapPhase || item.responseRetry || item.streamRecovery)) {
      return { ok: false, message: tr("目標聊天室目前正在執行其他佇列或定時發送。", "The target conversation is already running another queue or scheduled send.") };
    }

    state.scheduledSendActive = true;
    let leaseAcquired = false;
    let composerInserted = false;
    try {
      await waitFor(() => getComposerInput(), 10000, tr("找不到 ChatGPT 輸入框。", "The ChatGPT composer could not be found."), 200);
      await waitUntilReadyBeforeSend(15000);

      if (state.running || state.rolloverId || state.rolloverRecovering || state.rolloverJournal?.id || getScopeKeyForLocation() !== scopeKey) {
        return { ok: false, message: tr("聊天室狀態在發送前發生變化，為避免誤送已取消。", "The conversation state changed before sending, so the scheduled send was canceled.") };
      }

      const existingDraft = normalizeText(getComposerText());
      if (existingDraft) {
        return { ok: false, message: tr("輸入框已有未送出的文字，為避免覆蓋，本次定時發送失敗。", "There is already unsent text in the composer. The scheduled send failed to avoid overwriting it.") };
      }

      const lease = await acquireQueueLease(scopeKey);
      if (!lease.ok) {
        return {ok:false,message:leaseFailureMessage(lease)};
      }
      leaseAcquired = true;
      if (normalizeText(getComposerText())) {
        return { ok: false, message: tr("輸入框已有未送出的文字，為避免覆蓋，本次定時發送失敗。", "There is already unsent text in the composer. The scheduled send failed to avoid overwriting it.") };
      }

      await requireHighReasoningEffort();
      const snapshot = makeSubmissionSnapshot();
      const input = setComposerText(text);
      composerInserted = true;
      await wait(450);
      if (getScopeKeyForLocation() !== scopeKey || state.running) {
        clearComposerIfMatches(text);
        return { ok: false, message: tr("發送前聊天室或佇列狀態已改變，本次定時發送取消。", "The conversation or queue state changed before submission, so the scheduled send was canceled.") };
      }

      await requireHighReasoningEffort();
      assertReadyForSubmission(snapshot, text);
      await waitFor(
        () => getSendButton(true),
        10000,
        tr("送出按鈕沒有變成可點擊狀態。", "The send button did not become available."),
        250,
      );
      await ensureQueueLeaseBeforeSend(snapshot.scopeKey);
      assertReadyForSubmission(snapshot, text);
      const send=getSendButton(true);
      if (!send || send.isConnected===false) throw new Error("The send button did not become available");
      send.click();
      await waitForSubmissionConfirmed(snapshot, text, input);
      return { ok: true, submittedAt: Date.now() };
    } catch (error) {
      captureQueueDiagnostic("scheduled-error");
      if (composerInserted) clearComposerIfMatches(text);
      return {
        ok: false,
        message: error?.message || tr("定時訊息沒有成功送出。", "The scheduled message was not sent."),
      };
    } finally {
      if (leaseAcquired) await releaseQueueLease(scopeKey);
      state.scheduledSendActive = false;
      if (state.queue.length && !state.pausedReason && !state.running) setTimeout(requestAutoRun, 250);
      renderUi();
    }
  }

  // A prepared (pre-click) prompt can safely wait for the native control
  // indefinitely. The original draft and turn provenance remain mandatory.
  // Never use Enter, rewrite the draft, or replay an uncertain submission.
  async function waitForPreparedSendControl(item) {
    let stable=0,previous=null;
    return waitFor(()=>{
      throwIfQueueHardTimeout();
      throwIfConversationLimit();
      if (preparedSubmissionAccepted(item)) return true;
      if (!preparedViewMatches(item,true)) throw new Error("Prepared composer view state changed before submission");
      const input=getComposerInput(),draft=normalizeText(getComposerText());
      let reason="",send=null;
      if (!input||!draft) reason="prepared-composer-wait";
      else if (!ownsPreparedComposer(item)) throw new Error("Unqueued text is already in the ChatGPT composer; the prepared draft was changed");
      else {
        reason=item.responseRetry?(responseRetryReady(item)?"":"response-watchdog-blocked"):getConversationWaitReason();
        if(!reason) {
          send=getSendButton(true);
          if(!send) reason=getSendButton(false)?"send-control-disabled":"send-control-missing";
        }
      }
      reportQueueWait(reason,"before-send");
      // The previous turn can regress after the draft is inserted. Use the
      // same terminal API verification as the ordinary before-send wait.
      if(!item.responseRetry && reason==="completion-control-missing") void maybeRecoverBeforeSendCompletion();
      else beforeSendRecovery=null;
      if(!send||reason) {stable=0;previous=null;return false;}
      if(send!==previous) {stable=0;previous=send;}
      return ++stable>=3?send:false;
    },item.responseRetry?30000:Infinity,"The send button did not become available",250);
  }

  async function adoptPreparedSubmission(item) {
    if (!preparedSubmissionAccepted(item)) return false;
    const first=rolloverFirstPrompt(item);
    if(first && isConversationScope(state.scopeKey) && state.scopeKey===getScopeKeyForLocation()) {
      if(!bindAcceptedHandoff(item,first,state.scopeKey,location.pathname)) return false;
    } else {
      item.status="awaiting-response";
      item.submission.prepared=false;
      rememberRolloverAcceptance(item);
    }
    delete item.responseRetry;
    if (!(await storageSet(state))) throw new Error("Submission was confirmed but could not be saved; check before retrying");
    renderUi();
    return true;
  }

  // Only the verified empty rollover destination may send an acknowledgement
  // without High. The original handoff binding is not modified.
  function bootstrapFreshDraft(item) {
    const marker=state.rolloverDraft;
    return Boolean(item?.kind==="rollover" && marker?.id && state.queue[0]===item && state.running
      && !marker.acceptedUserKey && !state.abort && !state.userStopped
      && !state.storageFault && !state.leaseInterrupted && !state.scopeSwitching
      && !state.rolloverJournal?.id && !state.scheduledSendActive
      && isDraftScope(state.scopeKey) && state.scopeKey===getScopeKeyForLocation()
      && state.activeRunScope===state.scopeKey && state.leaseScope===state.scopeKey
      && isVerifiedProjectDraft(location.pathname,marker.project)
      && rolloverTargetPromptMatches(state,marker,item)
      && !getConversationTurns().length && !getLatestUserTurn()
      && !isWorkComposer(getComposerInput()) && !manualPasteBlocksComposer()
      && isConversationReadyToSubmit());
  }

  function bootstrapMenuClosed() {
    return !visibleReasoningMenus().length && getReasoningPicker()?.getAttribute("aria-expanded")!=="true"
      && !document.querySelector("[role='dialog'][aria-modal='true'],[role='alertdialog']");
  }

  function bootstrapAckReady(item) {
    return item?.bootstrapPhase==="ack" && bootstrapFreshDraft(item) && bootstrapMenuClosed();
  }

  function bootstrapExecutionRoute(item) {
    const receipt=item?.bootstrapReceipt;
    return Boolean(item?.kind==="rollover" && item.bootstrapPhase==="execute" && item.text==="hãy thực hiện"
      && state.queue[0]===item && receipt?.scope===state.scopeKey && isConversationScope(receipt.scope)
      && receipt.scope===getScopeKeyForLocation() && receipt.path===location.pathname
      && /^user:(?:id|virtual):/.test(receipt.userKey||""));
  }

  function bootstrapExecutionContext(item) {
    return Boolean(bootstrapExecutionRoute(item)
      && getTurnIdentity(getLatestUserTurn(),"user")===item.bootstrapReceipt.userKey
      && isConversationViewCurrent() && getAssistantCompletionControl()
      && isConversationReadyToSubmit());
  }

  // The acceptance key includes a render-dependent fingerprint. A completed
  // record-only Start can be remounted with a different key in the same chat.
  // Recover legacy receipts only by verifying the original sole user prompt
  // via the existing read-only conversation API, not by guessing from DOM.
  // Preserve an exact unsent pre-click editor while re-verifying Start.
  function bootstrapUnsentShape(item) {
    if(!item || item.responseRetry || item.streamRecovery) return false;
    if(["pending","waiting"].includes(item.status)) return !item.submission;
    const sent=item.submission;
    return item.status==="prepared" && sent?.prepared===true && !sent.acceptedUserKey
      && sent.scopeKey===item.bootstrapReceipt?.scope && sent.path===item.bootstrapReceipt?.path;
  }

  function bootstrapUnsentEditor(item) {
    if(!bootstrapUnsentShape(item)) return false;
    if(item.status!=="prepared") return !normalizeText(getComposerText());
    return preparedViewMatches(item,true) && (!normalizeText(getComposerText()) || ownsPreparedComposer(item));
  }

  async function repairBootstrapExecutionReceipt(item,manual=false) {
    const receipt=item?.bootstrapReceipt, scope=state.scopeKey, path=location.pathname;
    const user=getLatestUserTurn(), key=getTurnIdentity(user,"user"),snapshot=item?.submission;
    const draft=normalizeText(getComposerText());
    const ownedDraft=()=>item.submission===snapshot && normalizeText(getComposerText())===draft && bootstrapUnsentEditor(item);
    const eligible=()=>bootstrapExecutionRoute(item) && item.bootstrapReceipt===receipt
      && bootstrapUnsentShape(item) && ownedDraft()
      && !state.abort && !state.userStopped && !state.storageFault && !state.leaseInterrupted
      && !state.rolloverId && !state.rolloverJournal?.id && !state.rolloverDraft?.id
      && !manualPasteBlocksComposer()
      && getConversationTurns().filter(t=>t.role==="user").length===1
      && /^user:(?:id|virtual):/.test(key||"") && key===getTurnIdentity(getLatestUserTurn(),"user")
      && scope===getScopeKeyForLocation() && path===location.pathname
      && isConversationViewCurrent() && Boolean(getAssistantCompletionControl())
      && isConversationReadyToSubmit();
    if(!eligible() || key===receipt.userKey) return false;
    const expected=receipt.ackText?[receipt.ackText]:[...new Set([state.autoStopEnabled===true,state.autoStopEnabled!==true]
      .map(autoStopEnabled=>composeRolloverMessage({...state,autoStopEnabled}))
      .filter(Boolean).map(bootstrapAckText))];
    let verified="";
    for(const prompt of expected) {
      if(!eligible()) return false;
      if(await verifyOriginalPrompt(getLatestUserTurn(),prompt,true,manual,ownedDraft)) {verified=prompt;break;}
    }
    if(!verified || !eligible()) return false;
    await ensureQueueLeaseBeforeSend(scope);
    if(!eligible()) return false;
    item.bootstrapReceipt={...receipt,userKey:key,ackText:verified};
    if(!(await storageSet(state))) {
      item.bootstrapReceipt=receipt;
      throw new Error("Extension storage unavailable; bootstrap receipt not saved");
    }
    return bootstrapExecutionContext(item);
  }

  function bootstrapRetryCandidate(value,scope,path) {
    const item=value.queue?.[0], receipt=item?.bootstrapReceipt;
    return Boolean(value.pausedReason==="error" && ["handoff-unverified","reasoning-high-unavailable"].includes(value.lastFailureCode)
      && !value.userStopped && !value.abort && !value.storageFault && !value.rolloverId && !value.rolloverJournal?.id
      && !value.rolloverDraft?.id && value.scopeKey===scope
      && item?.kind==="rollover" && item.bootstrapPhase==="execute" && item.text==="hãy thực hiện"
      && bootstrapUnsentShape(item)
      && receipt?.scope===scope && receipt.path===path && /^user:(?:id|virtual):/.test(receipt.userKey||"")
      && !value.queue.slice(1).some(row=>row.status==="uncertain"));
  }

  // Automatic retry is limited to an unsent execution. It never resends the
  // acknowledgement, consumes repeats, or bypasses the final High guard.
  async function retryBootstrapExecution(manual=false) {
    const scope=state.scopeKey,path=location.pathname,head=state.queue[0];
    if(!state.initialized || state.running || state.runPromise || state.scopeSwitching || state.queueStartEditing
      || state.rolloverRecovering || state.scheduledSendActive || queueStartPending()
      || timeoutRolloverReceipt(state,scope,path)
      || !bootstrapRetryCandidate(state,scope,path) || scope!==getScopeKeyForLocation()
      || (!bootstrapUnsentEditor(head) && !preparedSubmissionAccepted(head))
      || manualPasteBlocksComposer() || findConversationLimitNotice()) return false;
    const key=JSON.stringify([scope,path,head.id]);
    if(!manual && state.bootstrapRetry?.key===key && Date.now()<state.bootstrapRetry.at) return false;
    state.bootstrapRetry={key,at:Date.now()+15000};
    state.queueStartEditing=true;
    let acquired=false;
    try {
      await state.pendingPersist;
      if(scope!==getScopeKeyForLocation() || path!==location.pathname || state.userStopped || state.storageFault) return false;
      const lease=await acquireQueueLease(scope);
      if(!lease.ok) return false;
      acquired=true;
      const saved=await storageGet(scope);
      if(!saved || scope!==getScopeKeyForLocation() || path!==location.pathname || state.userStopped || state.storageFault) return false;
      applySavedQueueState(saved);
      const item=state.queue[0];
      if(timeoutRolloverReceipt(state,scope,path) || item?.id!==head.id || !bootstrapRetryCandidate(state,scope,path)
        || manualPasteBlocksComposer() || findConversationLimitNotice()) return false;
      // Adopt a manually accepted execution rather than replaying it.
      if(preparedSubmissionAccepted(item)) {
        const acceptedKey=acceptedSubmissionKey(item);
        if(!acceptedKey) return false;
        item.status="awaiting-response";item.submission.prepared=false;
        item.submission.acceptedUserKey=acceptedKey;
        rememberRolloverAcceptance(item);
      } else {
        if(!bootstrapUnsentEditor(item)) return false;
        if(getReasoningPicker()?.getAttribute("aria-expanded")==="true" && !await closeReasoningMenu(reasoningOperationGuard())) return false;
        if(!bootstrapUnsentEditor(item) || !isConversationReadyToSubmit()) return false;
        if(!bootstrapExecutionContext(item) && !await repairBootstrapExecutionReceipt(item,manual)) return false;
        if(!bootstrapUnsentEditor(item) || !bootstrapExecutionContext(item)) return false;
      }
      if(scope!==getScopeKeyForLocation() || path!==location.pathname || state.userStopped || state.storageFault || state.leaseInterrupted) return false;
      state.pausedReason="";state.lastFailureCode="";state.lastError="";
      const ok=await storageSet(state,scope);
      if(!ok) {applySavedQueueState(saved);return false;}
      return true;
    } finally {
      if(acquired) await releaseQueueLease(scope);
      state.queueStartEditing=false;
      markManagerDirty();renderUi();requestAutoRun();
    }
  }

  function bootstrapReasoningReady(item) {
    if(item.responseRetry) return responseRetryReady(item) && bootstrapMenuClosed()
      && (item.bootstrapPhase==="ack" || reasoningEffortStatus()==="high");
    if(item.bootstrapPhase==="ack") return bootstrapAckReady(item);
    return bootstrapExecutionContext(item) && reasoningEffortStatus()==="high" && bootstrapMenuClosed();
  }

  async function ensureQueueItemReasoning(item) {
    if(item.responseRetry && item.bootstrapPhase) {
      if(!responseRetryReady(item)) throw new Error("Response watchdog: retry identity changed");
      if(item.bootstrapPhase==="execute" && (reasoningEffortStatus()!=="high" || !bootstrapMenuClosed())) await ensureHighReasoningEffort();
      if(!bootstrapReasoningReady(item)) throw new Error("High reasoning effort could not be confirmed; retry prompt preserved.");
      return;
    }
    if(item.bootstrapPhase==="ack") {
      if(!bootstrapAckReady(item)) throw new Error("Continuation handoff not yet verified; bootstrap acknowledgement blocked");
      return;
    }
    if(item.bootstrapPhase==="execute") {
      if(!bootstrapExecutionContext(item) && !await repairBootstrapExecutionReceipt(item)) throw new Error("Continuation handoff not yet verified; execution prompt blocked");
      if(reasoningPreference.pending) await reasoningPreference.pending;
      if(reasoningEffortStatus()!=="high" || !bootstrapMenuClosed()) await ensureHighReasoningEffort();
      if(!bootstrapReasoningReady(item)) throw new Error("High reasoning effort could not be confirmed; execution prompt preserved.");
      return;
    }
    if(item.kind!=="rollover" || state.useCurrentModel || !bootstrapFreshDraft(item)) {
      await requireHighReasoningEffort();return;
    }
    // A missing picker can report unsupported in a fresh document; that is
    // not sufficient for executing the real Start instructions.
    const selected=await ensureHighReasoningEffort();
    if(selected && reasoningEffortStatus()==="high" && bootstrapMenuClosed()) return;
    throwIfAborted();
    if(!bootstrapFreshDraft(item) || !bootstrapMenuClosed())
      throw new Error("High reasoning effort could not be confirmed; queue and draft preserved.");
    const prepared=item.status==="prepared" && item.submission?.prepared===true;
    const oldText=item.text;
    if(prepared ? !ownsPreparedComposer(item) : item.status!=="waiting" || Boolean(normalizeText(getComposerText())))
      throw new Error("Continuation handoff not yet verified; bootstrap acknowledgement blocked");
    await ensureQueueLeaseBeforeSend(state.scopeKey);
    throwIfAborted();
    if(!bootstrapFreshDraft(item) || !bootstrapMenuClosed() || (prepared ? !ownsPreparedComposer(item) : Boolean(normalizeText(getComposerText()))))
      throw new Error("Continuation handoff not yet verified; bootstrap acknowledgement blocked");
    item.bootstrapPhase="ack";
    item.text=bootstrapAckText(oldText);
    if(!(await storageSet(state))) throw new Error("Extension storage unavailable; bootstrap acknowledgement not sent");
    throwIfAborted();
    if(!bootstrapAckReady(item)) throw new Error("Continuation handoff not yet verified; bootstrap acknowledgement blocked");
    // Replace only the exact owned unsent editor if High disappeared after
    // preparation. A crash between storage and editor update fails closed.
    if(prepared) {
      if(!preparedViewMatches(item,true)||!composerTextMatches(oldText)) throw new Error("Prepared composer changed before submission; queue preserved");
      setComposerText(item.text);
      await waitForPreparedSendControl(item);
    } else if(normalizeText(getComposerText())) throw new Error("Unqueued text is already in the ChatGPT composer");
    markManagerDirty();renderUi();
    showToast("High unavailable in new chat. Sending the Start message for acknowledgement only.",{duration:5000});
  }

  // Replace the acknowledgement with the execution row in the same durable
  // completion transaction. The original queue and repeats remain untouched.
  function stageBootstrapExecution(value,item,outcome,scope,path,key) {
    if(item?.kind!=="rollover" || item.bootstrapPhase!=="ack" || item.status!=="awaiting-response" || value.queue[0]!==item
      || !outcome?.submitted || !outcome.completed || value.scopeKey!==scope
      || !isConversationScope(scope) || !/^user:(?:id|virtual):/.test(key||"") || item.submission?.acceptedUserKey!==key) return false;
    value.rolloverDraft=null;
    value.queue[0]={id:item.id+"-execute",kind:"rollover",text:"hãy thực hiện",repeatRemaining:1,status:"pending",submission:null,
      bootstrapPhase:"execute",bootstrapReceipt:{scope,path,userKey:key,ackText:item.text}};
    return true;
  }

  async function sendOne(item) {
    // A watchdog retry is the same logical repetition, not another queue
    // completion. It goes through the original durable prepare/send path.
    while(true) {
      const outcome=await sendOneAttempt(item);
      if(outcome.completed!=="resend") return outcome;
      throwIfAborted();
      await wait(450);
    }
  }

  async function sendOneAttempt(item) {
    if(!item.waitStartedAt && !item.submission?.submittedAt && !item.responseRetry?.previousSubmission?.submittedAt) {
      item.waitStartedAt=Date.now();
      if(!(await storageSet(state))) throw new Error("Extension storage unavailable; queue deadline not saved");
    }
    throwIfQueueHardTimeout();
    throwIfConversationLimit();
    // A late genuine completion before preparation wins over a missing-
    // response retry. Never discard a draft or adopt an unrelated response.
    if(item.responseRetry?.reason==="stream-recovery" && item.status==="pending" && item.streamRecovery) {
      const retry=item.responseRetry,recovery=item.streamRecovery;
      const recovered=()=>retry.scope===state.scopeKey && retry.scope===getScopeKeyForLocation() && retry.path===location.pathname
        && !normalizeText(getComposerText()) && isConversationViewCurrent() && !getConversationWaitReason()
        && getTurnIdentity(getLatestUserTurn(),"user")===retry.userKey && Boolean(getAssistantCompletionControl());
      if(recovered()) {
        await ensureQueueLeaseBeforeSend(retry.scope);
        throwIfAborted();
        if(recovered()) {
          if(retry.previousSubmission && (retry.previousWasRecovery===true || (retry.previousWasRecovery===undefined && recovery.attempts>1))) {
            // A previous recovery prompt completed; count it normally.
            item.status="awaiting-response";item.submission=retry.previousSubmission;delete item.responseRetry;
          } else {
            item.text=recovery.originalText;
            item.status=recovery.beforeSend?"pending":"awaiting-response";
            item.submission=recovery.beforeSend?null:recovery.originalSubmission;
            delete item.responseRetry;delete item.streamRecovery;
          }
          if(!(await storageSet(state))) throw new Error("Extension storage unavailable; late stream completion blocked");
        }
      }
    }
    if(item.responseRetry && item.responseRetry.reason!=="stream-recovery" && item.status==="pending" && !item.responseRetry.stopped) {
      const retry=item.responseRetry;
      if(retry.scope===state.scopeKey && retry.scope===getScopeKeyForLocation() && retry.path===location.pathname
        && !normalizeText(getComposerText()) && isConversationViewCurrent() && !getConversationWaitReason()
        && getTurnIdentity(getLatestUserTurn(),"user")===retry.userKey && acceptedPromptTextMatches(getLatestUserTurn(),item.text)
        && getAssistantCompletionControl() && retry.previousSubmission?.acceptedUserKey===retry.userKey) {
        await ensureQueueLeaseBeforeSend(retry.scope);
        throwIfAborted();
        if(retry.scope===getScopeKeyForLocation() && retry.path===location.pathname && !normalizeText(getComposerText())
          && getTurnIdentity(getLatestUserTurn(),"user")===retry.userKey && acceptedPromptTextMatches(getLatestUserTurn(),item.text)
          && !getConversationWaitReason() && getAssistantCompletionControl()) {
          item.status="awaiting-response";item.submission=retry.previousSubmission;delete item.responseRetry;
          if(!(await storageSet(state))) throw new Error("Extension storage unavailable; response watchdog blocked");
        }
      }
    }
    if (item.status==="prepared") await adoptPreparedSubmission(item);
    if (item.status === "awaiting-response" && item.submission) {
      item.status = "awaiting-response";
      storageSet(state);
      renderUi();
      const completed = await waitForResponseFinished(item.submission);
      return { submitted: true, completed };
    }

    const alreadyPrepared=item.status==="prepared" && item.submission?.prepared===true;
    if (!alreadyPrepared) {
      item.status="waiting";
      item.submission=null;
      storageSet(state);
      renderUi();
    }
    if(getReasoningPicker()?.getAttribute("aria-expanded")==="true" && !state.useCurrentModel) {
      const valid=reasoningOperationGuard();
      if(!await closeReasoningMenu(valid)) throw new Error("High reasoning effort menu could not be closed; queue and draft preserved.");
    }
    // A legacy retry may have been staged by 0.9.87. Its original
    // deadline, not another 30-second before-send error, owns recovery.
    const readyOutcome=await waitUntilReadyBeforeSend(undefined,alreadyPrepared?item:null);
    if(readyOutcome==="stream-recovery") return {submitted:false,completed:"resend"};
    await ensureQueueItemReasoning(item);
    throwIfAborted();
    const snapshot=alreadyPrepared?item.submission:makeSubmissionSnapshot();
    if (alreadyPrepared && !ownsPreparedComposer(item)) {
      if (await adoptPreparedSubmission(item)) return {submitted:true,completed:await waitForResponseFinished(item.submission)};
      // A cleared pre-click draft may be reinserted only in its original
      // unchanged view, never after a new turn or a navigation.
      if (!preparedViewMatches(item, true) || normalizeText(getComposerText())) throw new Error("Prepared composer changed before submission; review the original prompt before retrying");
      await ensureQueueLeaseBeforeSend(snapshot.scopeKey);
      throwIfAborted();
      if (!preparedViewMatches(item, true) || normalizeText(getComposerText()) || !(item.responseRetry?responseRetryReady(item):isConversationReadyToSubmit())) throw new Error("ChatGPT's work state changed before submission");
      setComposerText(item.text);
    }
    throwIfQueueHardTimeout();
    if (!alreadyPrepared) {
      if (normalizeText(getComposerText())) throw new Error("Unqueued text is already in the ChatGPT composer");
      snapshot.prepared=true;
      item.status="prepared";
      item.submission=snapshot;
      if (!(await storageSet(state))) throw new Error("Extension storage unavailable; message not sent");
      throwIfAborted();
      if (normalizeText(getComposerText()) || getScopeKeyForLocation()!==snapshot.scopeKey || location.pathname!==snapshot.path
        || getTurnIdentity(getLatestUserTurn(),"user")!==snapshot.userKeyBefore
        || getLastAssistantSignature()!==snapshot.assistantSignatureBefore || !(item.responseRetry?responseRetryReady(item):isConversationReadyToSubmit())) {
        item.status="pending";item.submission=null;
        throw new Error("ChatGPT's work state changed before submission");
      }
      setComposerText(item.text);
    }
    renderUi();
    // The editor can remount its controls after inserting multiline text.
    // Wait for the live control; never click a stale reference after an await.
    await wait(450);
    await waitForPreparedSendControl(item);
    if (await adoptPreparedSubmission(item)) return {submitted:true,completed:await waitForResponseFinished(item.submission)};
    await ensureQueueItemReasoning(item);
    await ensureQueueLeaseBeforeSend(snapshot.scopeKey);
    throwIfQueueHardTimeout();
    assertReadyForSubmission(snapshot, item.text, item);
    snapshot.submittedAt=Date.now();
    item.status="sending";
    if (!(await storageSet(state))) throw new Error("Extension storage unavailable; message not sent");
    let input;
    try {
      assertReadyForSubmission(snapshot,item.text,item);
      if (!state.leaseToken || state.leaseScope!==snapshot.scopeKey || state.leaseExpiresAt<=Date.now()) {
        markLeaseInterrupted("lease-lost");
        throw new Error("Queue lease lost before submission");
      }
      input=getComposerInput();
      const send=getSendButton(true);
      if (!send || !input || send.isConnected===false) throw new Error("The send button did not become available");
      item.status="uncertain";
      send.click();
    } catch(error) {
      if (item.status==="sending") item.status="prepared";
      throw error;
    }

    await waitForSubmissionConfirmed(snapshot, item.text, input);
    snapshot.prepared=false;
    item.status = "awaiting-response";
    item.submission = snapshot;
    delete item.responseRetry;
    rememberRolloverAcceptance(item);
    if (!(await storageSet(state))) throw new Error("Submission was confirmed but could not be saved; check before retrying");
    renderUi();

    const completed = await waitForResponseFinished(snapshot);
    return { submitted: true, completed };
  }

  function removeQueueItemById(id) {
    const index = state.queue.findIndex((item) => item.id === id);
    if (index >= 0) state.queue.splice(index, 1);
  }

  // Marker must be the final rendered line of actual assistant prose, not
  // an occurrence in an example, quoted text, tool/activity output or history.
  function hasAutoStopMarker(turn) {
    if(!turn || !isVisible(turn) || isCqsUi(turn)) return false;
    const excluded="pre,blockquote,li,table,details,button,[role='button'],[data-message-author-role='tool'],[data-message-role='tool'],[data-tool-call],[class~='group/activity-header']";
    const isFinalLine=value=>String(value||"").trimEnd().split(/\r?\n/).at(-1)?.trim()==="[CHATQUEUE:DONE]";
    const roots=[...turn.querySelectorAll(".markdown,[data-markdown-text-style='assistant-message']")].filter(n=>isVisible(n)&&!n.closest(excluded)&&!isCqsUi(n));
    const root=roots.at(-1)||turn;
    if(!isFinalLine(root.innerText)) return false;
    const blocks=[root,...root.querySelectorAll("p,div")];
    return blocks.some(node=>isVisible(node)&&!isCqsUi(node)&&!node.closest(excluded)
      && !node.querySelector("p,div,"+excluded) && isFinalLine(node.innerText));
  }

  function autoStopMatchesItem(item) {
    if(state.autoStopEnabled!==true || !item?.submission || state.scopeKey!==getScopeKeyForLocation()
      || !isConversationViewCurrent() || !getAssistantCompletionControl()) return false;
    const accepted=completedAcceptedSubmissionKey(item)||acceptedSubmissionKey(item);
    return Boolean(accepted && accepted===getTurnIdentity(getLatestUserTurn(),"user")
      && hasAutoStopMarker(getLatestAssistantTurn()));
  }

  function markAutoStopReached(value) {
    value.pausedReason="condition-met";
    value.lastFailureCode="";
    value.lastError="Auto Stop: task complete [CHATQUEUE:DONE]";
    value.autoRunArmed=false;
  }

  function lengthLimitedHeadCompleted(item) {
    if (!item?.submission || !["awaiting-response","uncertain","sending"].includes(item.status)) return false;
    const accepted=acceptedSubmissionKey(item);
    if(!accepted || !isConversationViewCurrent() || getNativeStopButton() || getStreamingIndicator()
      || getActiveWorkIndicator() || getActiveDictationControl() || getTranscriptionIndicator()) return false;
    const user=getLatestUserTurn(),assistant=getLatestAssistantTurn();
    const owner=user?.closest?.("[data-talvt-turn-state]");
    const completion=getModernTurnEvidence(assistant);
    return Boolean(owner && owner===assistant?.closest?.("[data-talvt-turn-state]") && completion?.complete);
  }

  function reconcileLengthLimitedHead() {
    const item=state.queue[0];
    if (!item||!["sending","uncertain","awaiting-response"].includes(item.status)) return;
    // Acknowledgement is never execution. An execution with a verified
    // final response can complete normally, including a valid Auto Stop.
    // Otherwise preserve its accepted receipt for a fresh Start rollover.
    if(item.bootstrapPhase==="ack") return;
    if (lengthLimitedHeadCompleted(item)) {
      const matched=state.autoStopEnabled===true && autoStopMatchesItem(item);
      if(matched) retireCompletedHandoff(state,item,{submitted:true,completed:true},getScopeKeyForLocation());
      consumeCompletedRepeat(state.queue,item.id);
      syncRunTotal();
      if(matched) {markAutoStopReached(state);return true;}
    } else {
      // Keep receipt: later native completion can resolve this exact attempt.
      item.status="uncertain";
    }
  }

  function reportQueueStopped() {
    const failure = state.storageFault ? "storage-unavailable" : state.userStopped ? "" : state.leaseInterrupted ? normalizeLeaseFailure(state.leaseFailure) : state.runStopCause || "state-changed";
    state.pausedReason = state.queue.length ? (failure ? "error" : "stopped") : "";
    state.lastFailureCode = failure;
    state.lastError = failure
      ? "Queue paused [" + failure + "]. Messages preserved."
      : tr("已停止後續佇列發送。", "Future queue sending was stopped.");
    if (failure) captureQueueDiagnostic("queue-stop", failure, "run-stop");
    showToast(state.lastError, state.queue.length ? {duration:7200,label:failure ? tr("重試","Retry") : tr("繼續","Resume"),action:"continue"} : {duration:4200});
  }

  async function startQueue() {
    if (state.rolloverJournal?.id || state.userStopped || state.rolloverId || state.rolloverRecovering || state.storageFault || state.pausedReason || state.running || state.scheduledSendActive || state.queue.length === 0 || state.scopeSwitching || state.queueStartEditing || queueStartPending()) return;

    const runScope = state.scopeKey;
    if (!runScope || getScopeKeyForLocation() !== runScope) {
      await switchQueueScopeIfNeeded();
      return;
    }

    const lease = await acquireQueueLease(runScope);
    if (!lease.ok) {
      const reason=normalizeLeaseFailure(lease.reason);
      const changed=state.leaseFailure!==reason;
      state.leaseFailure=reason;
      state.leaseFailureCount=(changed?0:state.leaseFailureCount)+1;
      const delay=Math.max(lease.retryAfterMs,Math.min(30000,1000*2**Math.min(state.leaseFailureCount,5)));
      state.leaseRetryAt=Date.now()+delay;
      if (changed || state.leaseFailureCount===1 || state.leaseFailureCount%5===0) {
        captureQueueDiagnostic("queue-lock",reason,"acquire-lease");
        showToast("Queue waiting for lock ["+reason+"]. Messages are preserved.", {duration:4200});
      }
      if (state.leaseRetryTimer) clearTimeout(state.leaseRetryTimer);
      state.leaseRetryTimer=setTimeout(()=>{
        state.leaseRetryTimer=null;
        if (!state.running && state.queue.length && state.scopeKey===runScope) requestAutoRun();
      },delay);
      renderUi();
      return;
    }

    if (state.scopeKey !== runScope || getScopeKeyForLocation() !== runScope) {
      await releaseQueueLease(runScope);
      return;
    }

    await Promise.resolve(state.pendingPersist).catch(() => undefined);
    if (state.storageFault) { await releaseQueueLease(runScope); return; }
    const latestSaved = await storageGet(runScope);
    if (!latestSaved) { await releaseQueueLease(runScope); return; }
    if(state.scopeKey!==runScope || getScopeKeyForLocation()!==runScope || state.scopeSwitching || (latestSaved.scopeKey && latestSaved.scopeKey!==runScope)) {await releaseQueueLease(runScope);return;}
    if (latestSaved && Array.isArray(latestSaved.queue)) applySavedQueueState(latestSaved);
    if (state.rolloverJournal?.id || state.rolloverId || state.pausedReason || state.queue.some(item => item.status === "uncertain") || queueStartPending()) { await releaseQueueLease(runScope); renderUi(); return; }
    if (!state.queue.length) {
      await releaseQueueLease(runScope);
      markManagerDirty();
      renderUi();
      return;
    }

    state.activeRunScope = runScope;
    state.queue = state.queue
      .map((item) => ({
        ...item,
        text: String(item.text || "").trim(),
        status: item.status === "prepared" && item.submission?.prepared === true ? "prepared" : item.status === "awaiting-response" && item.submission ? "awaiting-response" : ["sending", "uncertain"].includes(item.status) ? "uncertain" : "pending",
      }))
      .filter((item) => item.text);

    if (!state.queue.length) {
      showToast(tr("佇列裡沒有有效文字。", "The queue contains no valid text."));
      markManagerDirty();
      const emptyRunScope = state.activeRunScope || runScope;
      storageSet(state, emptyRunScope);
      await releaseQueueLease(emptyRunScope);
      if (state.activeRunScope === emptyRunScope) state.activeRunScope = "";
      renderUi();
      return;
    }

    state.running = true;
    state.runStopCause="";
    state.draftMigrationStage="idle";
    state.runStage="queue-start";
    state.userStopped = false;
    state.queueWaitReason = "";
    state.queueWaitPhase = "";
    state.queueWaitSince = 0;
    state.queueWaitCaptured = false;
    state.autoRunArmed = false;
    state.abort = false;
    state.pausedReason = "";
    state.lastError = "";
    state.runDone = 0;
    state.runTotal = queueRemainingSends(state.queue);
    closeManager();
    renderUi();

    let failed = false;
    let stopped = false;
    let rolloverPrepared = false;

    try {
      // A due start is consumed exactly once, under the normal run lease.
      // Persist before any send; retries/reload do not delay later messages.
      state.queueStartAt = 0;
      if (!(await storageSet(state))) throw new Error("Extension storage unavailable; queue start blocked");
      while (state.queue.length > 0 && !state.abort && !state.storageFault && !state.rolloverJournal?.id && state.pausedReason!=="condition-met") {
        const current = state.queue[0];
        state.runStage="handoff-guard";
        if (state.rolloverDraft?.id && current.kind!=="rollover" && !state.rolloverDraft.acceptedUserKey) {
          throw new Error("Continuation handoff not yet verified; ordinary queue send blocked");
        }
        if (current.kind==="rollover" && state.rolloverDraft?.id && (!rolloverTargetPromptMatches(state,state.rolloverDraft,current)
          || (isDraftScope(state.scopeKey)&&!isVerifiedProjectDraft(location.pathname,state.rolloverDraft.project)))) {
          throw new Error("Continuation handoff differs from saved Start new conversation message; send blocked");
        }
        state.runStage="send-or-wait";
        const outcome = await sendOne(current);

        // An accepted submission remains awaiting-response until completion.
        // Losing a lease or stopping while waiting must not consume that head.
        if (outcome.submitted && outcome.completed) {
          // A hidden tab can wake after expiration before the renewal
          // timer executes. Never consume an accepted receipt in that gap.
          if(runningLeaseExpired(state)) markLeaseInterrupted(state.leaseFailure||"lease-lost");
          if(state.leaseInterrupted) {stopped=true;break;}
          state.runStage="commit-completion";
          const acknowledging=current.bootstrapPhase==="ack";
          const recoveringPrevious=current.streamRecovery?.beforeSend===true;
          const autoStopReached=!acknowledging && state.autoStopEnabled===true && autoStopMatchesItem(current);
          if(acknowledging) {
            const scope=getScopeKeyForLocation(),key=completedAcceptedSubmissionKey(current)||acceptedSubmissionKey(current);
            if(!getAssistantCompletionControl() || !stageBootstrapExecution(state,current,outcome,scope,location.pathname,key))
              throw new Error("Continuation handoff not yet verified; execution prompt blocked");
          } else {
            retireCompletedHandoff(state,current,outcome,getScopeKeyForLocation());
            consumeCompletedRepeat(state.queue,current.id);
          }
          if(autoStopReached) markAutoStopReached(state);
          if(!recoveringPrevious) state.runDone += 1;
          syncRunTotal();
          if (!(await storageSet(state))) throw new Error("Completed repetition could not be saved; queue paused");
          // Auxiliary prompt UI must not interrupt the durable queue lifecycle.
          try {
            const hook=window.__CQS_HANDOFF_PROMPT__?.onQueueItemCompleted;
            if(!acknowledging && !recoveringPrevious && typeof hook==="function") Promise.resolve(hook.call(window.__CQS_HANDOFF_PROMPT__,current.kind||"")).catch(()=>{});
          } catch (_) {}
          state.queueWaitReason="";
          state.queueWaitPhase="";
          state.queueWaitSince=0;
          state.queueWaitCaptured=false;
          state.runStage="between-sends";
          markManagerDirty();
          renderUi();
          if(autoStopReached) {showToast("Auto Stop: task complete. Remaining queue preserved.",{duration:8000});break;}
        }

        if (!outcome.completed || state.abort) {
          stopped = true;
          break;
        }
        await wait(450);
      }

      stopped = stopped || state.abort || state.storageFault || Boolean(state.rolloverJournal?.id);
      if (state.pausedReason==="condition-met") {
        // The completion and stop were saved together under the active lease.
      } else if (!stopped && state.queue.length === 0) {
        state.pausedReason = "";
        state.lastError = tr("佇列已全部送出。", "All queued messages were sent.");
        showToast(state.lastError);
      } else if (stopped) {
        reportQueueStopped();
      }
    } catch (error) {
      if(error instanceof QueueHardTimeoutError) {
        failed=true;
        state.pausedReason="error";state.lastFailureCode="response-timeout-rollover";
        state.lastError="Queue hard timeout: opening a new conversation";
        captureQueueDiagnostic("hard-timeout-rollover",state.lastFailureCode);
        rolloverPrepared=await prepareConversationRollover(state.activeRunScope||runScope,true);
        if(!rolloverPrepared) showToast("Timeout continuation blocked ["+(state.rolloverBlock||"state-changed")+"]. Queue preserved.",{duration:8000});
      } else if (error instanceof ConversationLimitError) {
        failed = true;
        state.pausedReason = "error";
        state.lastFailureCode = "conversation-length-limit";
        state.lastError = "Conversation length limit reached";
        captureQueueDiagnostic("conversation-length-limit", state.lastFailureCode);
        if(reconcileLengthLimitedHead()) {
          if(!(await storageSet(state))) throw new Error("Auto Stop completion could not be saved");
          showToast("Auto Stop: task complete. Remaining queue preserved.",{duration:8000});
        } else {
          rolloverPrepared = await prepareConversationRollover(state.activeRunScope || runScope);
          if (!rolloverPrepared) showToast("Conversation limit: queue preserved [" + (state.rolloverBlock || "rollover-blocked") + "].", {duration: 8000});
        }
      } else if (error instanceof QueueAbortError) {
        stopped = true;
        if (state.queue[0] && !["uncertain", "awaiting-response", "prepared"].includes(state.queue[0].status)) {
          if (state.queue[0].status === "sending") clearComposerIfMatches(state.queue[0].text);
          state.queue[0].status = "pending";
          state.queue[0].submission = null;
        }
        // A prepared draft can turn into a conversation on manual Send
        // before the route monitor runs. Keep a recoverable error, not a
        // manual Stop, so the new accepted prompt can be reconciled.
        if (!state.userStopped && state.queue[0]?.status==="prepared" && preparedSubmissionAccepted(state.queue[0])) {
          failed=true;
          state.pausedReason="error";
          state.lastFailureCode="state-changed";
        } else reportQueueStopped();
      } else {
        failed = true;
        state.lastFailureCode = state.leaseInterrupted ? normalizeLeaseFailure(state.leaseFailure) : classifyQueueError(error, state.queueWaitReason, state.storageFault);
        captureQueueDiagnostic("queue-error", state.lastFailureCode);
        if (state.queue[0]) {
          if (!["awaiting-response", "uncertain", "prepared"].includes(state.queue[0].status)) {
            if (state.queue[0].status === "sending") clearComposerIfMatches(state.queue[0].text);
            state.queue[0].status = "pending";
            state.queue[0].submission = null;
          }
        }
        state.pausedReason = state.queue.length ? "error" : "";
        state.lastError = tr("佇列發送失敗。", "Queue sending failed.") + " [" + state.lastFailureCode + "]";
        showToast(state.lastError, state.queue.length ? { duration: 7200, label: tr("重試", "Retry"), action: "continue" } : { duration: 5200 });
        console.error("[CQS] queue failed: " + state.lastFailureCode);
      }
    } finally {
      const finalRunScope = state.activeRunScope || runScope;
      const shouldRestartForRace = !failed && !stopped && !state.abort && !state.storageFault && !state.pausedReason && state.queue.length > 0;
      state.queueWaitReason = "";
      state.queueWaitPhase = "";
      state.autoRunArmed = false;
      state.abort = false;
      state.runTotal = 0;
      state.runDone = 0;
      // Never commit stale in-memory queue state after losing ownership.
      // The next run reads the authoritative snapshot again under a new lease.
      if (!state.leaseInterrupted) await storageSet(state, finalRunScope);
      const interrupted=state.leaseInterrupted;
      const userStopped=state.userStopped;
      await releaseQueueLease(finalRunScope);
      state.running = false;
      state.runStage="idle";
      if (state.activeRunScope === finalRunScope) state.activeRunScope = "";
      let recover=false;
      if (interrupted && !state.storageFault && state.scopeKey===finalRunScope && getScopeKeyForLocation()===finalRunScope && !state.scopeSwitching) {
        const saved=await storageGet(finalRunScope);
        if (saved && Array.isArray(saved.queue) && state.scopeKey===finalRunScope && getScopeKeyForLocation()===finalRunScope) {
          applySavedQueueState(saved);
          if (userStopped && state.queue.length && state.pausedReason!=="condition-met") state.pausedReason="stopped";
          else if (!userStopped && state.pausedReason==="error" && ["lease-lost","lease-timeout","runtime-disconnected","background-unavailable","lease-storage-unavailable"].includes(state.lastFailureCode)
            && !state.rolloverId && !state.rolloverJournal?.id && !state.queue.some(item=>item.status==="uncertain")) {
            state.pausedReason="";state.lastFailureCode="";
          }
          if (!userStopped && !state.pausedReason && !state.rolloverId && !state.rolloverJournal?.id && !state.queue.some(item=>item.status==="uncertain")) {
            state.leaseRetryAt=Date.now()+2000;
            recover=state.queue.length>0;
          }
        }
      }
      markManagerDirty();
      renderUi();
      if (rolloverPrepared && !state.storageFault && !interrupted) navigateConversationRollover();
      if (recover) setTimeout(requestAutoRun,2200);
      else if (shouldRestartForRace && !interrupted && state.scopeKey === finalRunScope) setTimeout(requestAutoRun, 180);
    }
  }

  let scheduled = false;
  function scheduleUiRefresh() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      ensureQueueButton();
      placePreviewBar();
      if (state.schedulePanelOpen) positionSchedulePanel();
      renderUi();
    }, 250);
  }

  function canRecoverPreparedTimeout(value) {
    const head=value.queue[0];
    return value.pausedReason==="error"&&["send-control-timeout","composer-draft"].includes(value.lastFailureCode)
      && head?.status==="prepared"&&head.submission?.prepared===true
      && !value.userStopped&&!value.rolloverId&&!value.rolloverJournal?.id
      && ownsPreparedComposer(head)&&isConversationReadyToSubmit()
      && Boolean(getSendButton(true));
  }

  // Recover the old scope-transfer timeout only when the accepted prompt
  // receipt belongs to this exact destination and still matches the DOM.
  // This never consumes a repetition or changes it back to pending.
  function canRecoverAcceptedMigration(value) {
    const head=value.queue[0],receipt=head?.submission;
    return Boolean(value.pausedReason==="error" && value.lastFailureCode==="state-changed"
      && !value.userStopped && !value.rolloverId && !value.rolloverJournal?.id
      && value.scopeKey===getScopeKeyForLocation() && head?.status==="awaiting-response"
      && receipt?.acceptedUserKey && draftSubmissionRouteMatches(receipt,value.scopeKey)
      && acceptedSubmissionKey(head)===receipt.acceptedUserKey);
  }

  function matchingAcceptedHandoff(item) {
    if(!["prepared","uncertain"].includes(item?.status)) return null;
    const user=rolloverFirstPrompt(item);
    return user&&acceptedPromptTextMatches(user,item.text)?user:null;
  }

  async function recoverPreparedAfterManualSend() {
    const head=state.queue[0];
    if (!state.initialized || state.running || state.runPromise || state.userStopped || state.pausedReason!=="error"
      || state.storageFault || state.scopeSwitching || state.queueStartEditing || state.rolloverRecovering
      || state.rolloverId || state.rolloverJournal?.id || state.scheduledSendActive
      || (!preparedSubmissionAccepted(head)&&!matchingAcceptedHandoff(head)&&!canRecoverPreparedTimeout(state)&&!canRecoverAcceptedMigration(state)
        && !(canResumeReasoningPause(state)&&(state.useCurrentModel?currentModelReady():reasoningEffortStatus()==="high")))) return;
    const scope=state.scopeKey;
    if (scope!==getScopeKeyForLocation() || timeoutRolloverReceipt(state,scope,location.pathname)) return;
    if (state.lastLeaseAttemptScope===scope&&state.lastLeaseAttempt?.ok===false&&Date.now()-state.lastLeaseAttempt.atMs<5000) return;
    state.queueStartEditing=true;
    let acquired=false;
    try {
      await state.pendingPersist;
      if (scope!==getScopeKeyForLocation()) return;
      const lease=await acquireQueueLease(scope);
      if (!lease.ok) return;
      acquired=true;
      const saved=await storageGet(scope);
      if (!saved || scope!==getScopeKeyForLocation()) return;
      applySavedQueueState(saved);
      const item=state.queue[0];
      if (state.pausedReason!=="error" || state.rolloverId || state.userStopped || timeoutRolloverReceipt(state,scope,location.pathname)) return;
      const handoff=matchingAcceptedHandoff(item);
      if(handoff && isConversationScope(scope)) {
        if(!bindAcceptedHandoff(item,handoff,scope,location.pathname)) return;
      } else if (preparedSubmissionAccepted(item)) {
        item.status="awaiting-response";
        item.submission.prepared=false;
        rememberRolloverAcceptance(item);
      } else if (!canRecoverPreparedTimeout(state)&&!canRecoverAcceptedMigration(state)
        && !(canResumeReasoningPause(state)&&(state.useCurrentModel?currentModelReady():reasoningEffortStatus()==="high"))) return;
      // Keep the original receipt and repeats. A recovered accepted migration
      // resumes waiting for the existing response, never replays the prompt.
      state.pausedReason="";
      state.lastFailureCode="";
      const result=await sendLeaseMessage({type:"CQS_QUEUE_LEASE_SAVE",scopeKey:scope,token:state.leaseToken,snapshot:serializeQueueState(state,scope)});
      if (!result.ok) applySavedQueueState(saved);
    } finally {
      if (acquired) await releaseQueueLease(scope);
      state.queueStartEditing=false;
      markManagerDirty();
      renderUi();
      requestAutoRun();
    }
  }

  // Wake ordinary queue polling, but never shorten safety delays.
  const queuePollWaiters=new Set();
  function waitForQueuePoll() {
    return new Promise(resolve=>{
      const began=Date.now();
      let timer;
      const done=()=>{clearTimeout(timer);queuePollWaiters.delete(wake);resolve();};
      const wake=()=>{if(Date.now()-began>=650) done();};
      queuePollWaiters.add(wake);
      timer=setTimeout(done,650);
    });
  }
  function wakeQueuePoll() {
    for(const wake of [...queuePollWaiters]) wake();
  }
  const queueHealth={lastTickAt:0,lastAlarmAt:0,lastAlarmDelayMs:null,maxTickGapMs:0,hiddenAt:0,lastHidden:null};
  function queueHealthSample(now=Date.now()) {
    const gap=queueHealth.lastTickAt?now-queueHealth.lastTickAt:0;
    queueHealth.maxTickGapMs=Math.max(queueHealth.maxTickGapMs,gap);
    queueHealth.lastTickAt=now;
    if(document.visibilityState==="hidden" && state.queue.length) {
      if(!queueHealth.hiddenAt) queueHealth.hiddenAt=now;
      queueHealth.lastHidden={atMs:now,hiddenForMs:Math.max(0,now-queueHealth.hiddenAt),tickGapMs:gap,
        running:state.running,pausedReason:effectiveQueuePause(state),failureCode:safeFailureCode(state.lastFailureCode),
        waitReason:safeFailureCode(state.queueWaitReason),status:state.queue[0]?.status||"",
        leaseValid:Boolean(state.leaseToken && state.leaseExpiresAt>now),tailGap:Boolean(getConversationTailGap())};
    }
  }
  function queueHealthVisibilityChanged() {
    const now=Date.now();
    if(document.visibilityState==="hidden") {queueHealth.hiddenAt=now;queueHealthSample(now);}
    else {
      if(queueHealth.hiddenAt && queueHealth.lastHidden) queueHealth.lastHidden={...queueHealth.lastHidden,
        hiddenDurationMs:Math.max(0,now-queueHealth.hiddenAt),lastHiddenSampleAgeMs:Math.max(0,now-queueHealth.lastHidden.atMs)};
      queueHealth.hiddenAt=0;queueHealthSample(now);
    }
  }

  // Separate persistent focus journal. No prompt, conversation URL, DOM
  // text, receipt ID, lease token, or credentials are recorded here.
  const FOCUS_TRACE_KEY="cqs_queue_focus_trace_v1:";
  let focusTraceWrites=Promise.resolve();
  let focusTraceLastTick=0,focusTraceLastWrite=0,focusTraceLastSignature="",focusTraceUnfocused=false;
  function appendFocusTrace(event) {
    const storage=(firefoxApi||chromeApi)?.storage?.local,tabId=state.tabId;
    if(!storage?.get || !storage?.set || !Number.isInteger(tabId) || tabId<0) return;
    const key=FOCUS_TRACE_KEY+tabId;
    focusTraceWrites=focusTraceWrites.catch(()=>{}).then(async()=>{
      const old=(await storage.get(key))?.[key]||{};
      const events=(Array.isArray(old.events)?old.events:[]).concat(event).sort((a,b)=>a.atMs-b.atMs).slice(-240);
      const lastUnfocused=event.unfocused?event:old.lastUnfocused||null;
      const lastGap=event.tickGapMs>=20000?event:old.lastGap||null;
      await storage.set({[key]:{schema:"cqs.queue.focus-trace.v1",events,lastUnfocused,lastGap}});
    }).catch(()=>{});
  }
  function preserveUnfocusedDiagnostic(report) {
    if(report.trigger==="manual" || state.tabId<0 || !state.queue.length && !state.rolloverJournal?.id) return;
    const entry=report.trigger==="focus-lost";
    if(!entry && document.visibilityState!=="hidden" && document.hasFocus()) return;
    const storage=(firefoxApi||chromeApi)?.storage?.local;
    if(!storage?.set) return;
    const key=(entry?"cqs_queue_unfocused_entry_v1:":"cqs_queue_unfocused_failure_v1:")+state.tabId;
    focusTraceWrites=focusTraceWrites.catch(()=>{}).then(()=>storage.set({[key]:report})).catch(()=>{});
  }
  function focusTraceSnapshot(event,now,gap,unfocused) {
    const head=state.queue[0],monitor=state.responseMonitor;
    const sample={atMs:now,event,unfocused,visibility:document.visibilityState,focused:document.hasFocus(),tickGapMs:gap,
      queueCount:state.queue.length,running:state.running,pausedReason:effectiveQueuePause(state),failureCode:safeFailureCode(state.lastFailureCode),
      waitReason:safeFailureCode(state.queueWaitReason),waitPhase:state.queueWaitPhase,waitMs:state.queueWaitSince?Math.max(0,now-state.queueWaitSince):0,
      runStage:state.runStage,headStatus:head?.status||"",headKind:head?.kind||"",bootstrapPhase:head?.bootstrapPhase||"",
      acceptedReceipt:Boolean(head?.submission?.acceptedUserKey),responseAgeMs:head?.submission?.submittedAt?Math.max(0,now-head.submission.submittedAt):null,
      leaseValid:Boolean(state.leaseToken && state.leaseExpiresAt>now),leaseRemainingMs:Math.max(0,state.leaseExpiresAt-now),
      leaseFailure:safeFailureCode(state.leaseFailure),leaseInterrupted:state.leaseInterrupted,userStopped:state.userStopped,
      autoRunArmed:state.autoRunArmed,runPromise:Boolean(state.runPromise),healthBusy:queueHealthBusy,
      monitorActive:monitor.active,monitorPending:monitor.pendingUser,alarmAgeMs:queueHealth.lastAlarmAt?Math.max(0,now-queueHealth.lastAlarmAt):null};
    try {Object.assign(sample,{currentView:isConversationViewCurrent(),tailGap:Boolean(getConversationTailGap()),
      nativeStop:Boolean(getNativeStopButton()),streaming:Boolean(getStreamingIndicator()),activeWork:Boolean(getActiveWorkIndicator()),
      completion:Boolean(getAssistantCompletionControl()),draftPresent:Boolean(normalizeText(getComposerText())),
      sendReady:Boolean(getSendButton(true)),reasoning:reasoningEffortStatus(),reasoningStage:reasoningPreference.stage});}
    catch (_) {sample.domProbeFailed=true;}
    return sample;
  }
  function recordQueueFocusTrace(event="tick",now=Date.now()) {
    const unfocused=event==="blur" || event==="pagehide" || event==="freeze" || document.visibilityState==="hidden" || !document.hasFocus();
    const gap=focusTraceLastTick?Math.max(0,now-focusTraceLastTick):0;
    // Only independent periodic ticks update the clock: a focus event
    // must report the gap since the last actual timer callback.
    if(event==="tick") focusTraceLastTick=now;
    const active=state.initialized && (state.queue.length>0 || Boolean(state.rolloverJournal?.id) || state.running);
    const entering=active && unfocused && !focusTraceUnfocused;
    const leaving=focusTraceUnfocused && !unfocused;
    if(!active && !leaving && !focusTraceUnfocused) return;
    if(!unfocused && !leaving && event==="tick" && gap<20000) return;
    const sample=focusTraceSnapshot(entering?"focus-lost":leaving?"focus-regained":event,now,gap,unfocused);
    const signature=JSON.stringify([sample.running,sample.pausedReason,sample.failureCode,sample.waitReason,sample.headStatus,sample.runStage,sample.leaseValid,sample.currentView,sample.tailGap,sample.nativeStop,sample.reasoning]);
    const changed=signature!==focusTraceLastSignature;
    if(event==="tick" && !entering && !leaving && gap<20000 && now-focusTraceLastWrite<30000 && (!changed || now-focusTraceLastWrite<5000)) return;
    focusTraceLastSignature=signature;focusTraceLastWrite=now;focusTraceUnfocused=unfocused;
    appendFocusTrace(sample);
    if(entering) captureQueueDiagnostic("focus-lost",state.queueWaitReason,state.queueWaitPhase);
  }

  let reasoningPauseRetry=null;
  async function retryUnsentReasoningPause() {
    const scope=state.scopeKey,path=location.pathname,head=state.queue[0];
    if(!state.initialized || state.running || state.runPromise || state.scopeSwitching || state.queueStartEditing
      || state.rolloverRecovering || state.scheduledSendActive || queueStartPending() || state.abort
      || timeoutRolloverReceipt(state,scope,path)
      || !canResumeReasoningPause(state) || state.queue.some(row=>row.status==="uncertain")
      || manualPasteBlocksComposer() || findConversationLimitNotice()) return false;
    const key=JSON.stringify([scope,path,head.id]);
    if(reasoningPauseRetry?.key===key && Date.now()<reasoningPauseRetry.at) return false;
    reasoningPauseRetry={key,at:Date.now()+15000};
    state.queueStartEditing=true;
    let acquired=false;
    try {
      await state.pendingPersist;
      if(scope!==state.scopeKey || scope!==getScopeKeyForLocation() || path!==location.pathname || state.userStopped || state.storageFault) return false;
      const lease=await acquireQueueLease(scope);
      if(!lease.ok) return false;
      acquired=true;
      const saved=await storageGet(scope);
      if(!saved || scope!==state.scopeKey || scope!==getScopeKeyForLocation() || path!==location.pathname || state.userStopped || state.storageFault) return false;
      applySavedQueueState(saved);
      const item=state.queue[0];
      if(timeoutRolloverReceipt(state,scope,path) || item?.id!==head.id || item.text!==head.text || !canResumeReasoningPause(state)
        || state.queue.some(row=>row.status==="uncertain") || manualPasteBlocksComposer() || findConversationLimitNotice()) return false;
      state.pausedReason="";state.lastFailureCode="";
      const result=await sendLeaseMessage({type:"CQS_QUEUE_LEASE_SAVE",scopeKey:scope,token:state.leaseToken,snapshot:serializeQueueState(state,scope)});
      if(!result.ok) {applySavedQueueState(saved);return false;}
      return true;
    } finally {
      if(acquired) await releaseQueueLease(scope);
      state.queueStartEditing=false;markManagerDirty();renderUi();requestAutoRun();
    }
  }

  let queueHealthBusy=false;
  async function runQueueHealthWake(sentAt=0) {
    if(sentAt>0) {queueHealth.lastAlarmAt=Date.now();queueHealth.lastAlarmDelayMs=Math.max(0,queueHealth.lastAlarmAt-sentAt);}
    if(!state.initialized || !state.queue.length && !state.rolloverJournal?.id) return;
    wakeQueuePoll();
    if(queueHealthBusy) return;
    queueHealthBusy=true;
    try {
      queueHealthSample();
      if(runningLeaseExpired(state)) markLeaseInterrupted(state.leaseFailure||"lease-lost");
      recoverQueueTailView();
      responseMonitorTick();
      if(!state.running && !state.runPromise && !state.userStopped && !state.storageFault) {
        await checkRolloverRecovery();
        if(state.userStopped || state.rolloverId || state.rolloverJournal?.id || timeoutRolloverReceipt(state,state.scopeKey,location.pathname)) return;
        await recoverPreparedAfterManualSend();
        await retryPausedAcceptedResponse();
        await retryBootstrapExecution();
        await retryUnsentReasoningPause();
        requestAutoRun();
      }
      renderUi();
    } finally {queueHealthBusy=false;}
  }
  function registerContentRuntimeMessages() {
    const runtime = (firefoxApi || chromeApi)?.runtime;
    if (!runtime?.onMessage?.addListener) return;
    runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if(message?.type==="CQS_QUEUE_HEALTH_WAKE") {
        void runQueueHealthWake(Number(message.sentAt)||0).catch(error=>console.warn("[CQS] health wake:",classifyQueueError(error,state.queueWaitPhase,state.storageFault)));
        const reply={ok:true,queueActive:Boolean(state.queue.length||state.rolloverJournal?.id||state.running),focused:document.hasFocus(),hidden:document.visibilityState==="hidden"};
        if(firefoxApi && !isChromiumBuild) return Promise.resolve(reply);
        sendResponse(reply);return false;
      }
      if (!message || message.type !== "CQS_SCHEDULE_FIRE") return undefined;
      const task = sendScheduledText(message).finally(() => {
        setTimeout(() => { void refreshScheduledItems(); }, 250);
      });
      if (firefoxApi && !isChromiumBuild) return task;
      task.then(sendResponse, (error) => sendResponse({
        ok: false,
        message: error?.message || tr("定時發送失敗。", "Scheduled send failed."),
      }));
      return true;
    });
  }

  async function init() {
    if(!(await initializeTabContext())) {
      showToast("ChatQueue could not verify this browser tab. Reload the page; no queue was loaded.",{duration:10000});
      return;
    }
    state.scopeKey = getScopeKeyForLocation();
    state.scopePath = location.pathname;
    await claimLegacyQueueForCurrentScope();
    if (state.tabId >= 0) {
      state.rolloverJournal = await readRolloverJournalForScope(state.scopeKey,true);
      await recoverConversationRollover(state.scopeKey);
    }

    const [saved, notificationSettings] = await Promise.all([
      storageGet(state.scopeKey),
      notificationSettingsGet(),
      refreshQueueLimit(),
    ]);
    state.notificationSettings = notificationSettings;
    if (saved) applySavedQueueState(saved);
    state.initialized = true;

    scheduleUiRefresh();
    void refreshScheduledItems();
    if (state.queue.length && !state.pausedReason) {
      setTimeout(requestAutoRun, 650);
    }

    resetResponseMonitor({ keepBusy: true });

    const handleStorageChange = (changes, areaName) => {
      if (areaName !== "local") return;

      if (QUEUE_SETTINGS.keys.some(key=>Object.prototype.hasOwnProperty.call(changes||{},key))) {
        // Re-read the pair together; a partial/deletion event is not a reset.
        void refreshQueueLimit().then(()=>{markManagerDirty();renderUi();});
      }

      if (changes?.[SCHEDULE_STORAGE_KEY]) {
        void refreshScheduledItems();
      }

      if (changes?.[NOTIFICATION_SETTINGS_KEY]) {
        state.notificationSettings = {
          ...DEFAULT_NOTIFICATION_SETTINGS,
          ...(changes[NOTIFICATION_SETTINGS_KEY].newValue || {}),
        };
        if (state.notificationSettings.enabled && state.notificationSettings.sound) prepareCompletionAudio();
      }

      const scopedKey = getScopedStorageKey(state.scopeKey);
      if (changes?.[scopedKey] && !state.running && !state.scopeSwitching && !state.storageFault && !state.queueStartEditing && !state.rolloverRecovering) {
        applySavedQueueState(changes[scopedKey].newValue || {});
        markManagerDirty();
        renderUi();
        if (state.queue.length && !state.pausedReason) setTimeout(requestAutoRun, 300);
      }
    };
    try {
      (firefoxApi || chromeApi)?.storage?.onChanged?.addListener(handleStorageChange);
    } catch (_) {}
    // Cover settings changed between initial read and listener registration.
    await refreshQueueLimit();

    window.addEventListener("paste", onManualComposerPaste, {capture:true});
    document.addEventListener("pointerdown", prepareCompletionAudio, { passive: true });
    document.addEventListener("keydown", prepareCompletionAudio, { passive: true });
    document.addEventListener("cqs:direct-download-status", (event) => {
      const message = String(event?.detail?.message || "").trim();
      if (!message) return;
      showToast(message, { duration: event?.detail?.kind === "error" ? 5200 : 2600 });
    });

    const observer = new MutationObserver((mutations) => {
      if (mutations.some((mutation) => !isCqsUi(mutation.target))) {scheduleUiRefresh();wakeQueuePoll();}
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, attributes:true,
      attributeFilter:["data-talvt-turn-state","data-virtualized-turns-below","data-selected-reasoning-effort","aria-busy"] });
    setInterval(scheduleUiRefresh, 1800);
    setInterval(responseMonitorTick, 650);
    // This is independent of focus/visibility-change events, so a hidden
    // tab can remount its newest turns and resume without user interaction.
    setInterval(recoverQueueTailView, 1500);
    setInterval(autoRetryOnError, 1500);
    setInterval(maintainHighOnNewDraft, 1500);
    // Local wall-clock gate. Timers may be throttled or suspended; a due
    // queue is rechecked on tab wake, reload and the next tick.
    const checkQueueStart = () => {
      if (state.queueStartAt > 0 && !queueStartPending()) requestAutoRun();
    };
    setInterval(checkQueueStart, 1000);
    setInterval(checkRolloverRecovery, 1500);
    setInterval(()=>{void recoverPreparedAfterManualSend();},1500);
    setInterval(()=>{void retryPausedAcceptedResponse().catch(error=>console.warn("[CQS] accepted response retry:",classifyQueueError(error,"after-send",state.storageFault)));},1500);
    setInterval(()=>{void retryBootstrapExecution().catch(error=>console.warn("[CQS] bootstrap retry:",classifyQueueError(error,"before-send",state.storageFault)));},1500);
    const checkOnWake=()=>{
      if(runningLeaseExpired(state)) markLeaseInterrupted(state.leaseFailure||"lease-lost");
      checkQueueStart();void checkRolloverRecovery();
      if(!state.running && !state.runPromise) requestAutoRun();
      renderUi();
    };
    setInterval(()=>{void runQueueHealthWake().catch(error=>console.warn("[CQS] health tick:",classifyQueueError(error,state.queueWaitPhase,state.storageFault)));},5000);
    // Independent logging even if a recovery promise stalls. Focus
    // events append to the log; they never erase the last unfocused sample.
    setInterval(()=>recordQueueFocusTrace(),5000);
    for(const event of ["blur","focus","pagehide","pageshow"]) window.addEventListener(event,()=>recordQueueFocusTrace(event));
    for(const event of ["visibilitychange","freeze","resume"]) document.addEventListener(event,()=>recordQueueFocusTrace(event));
    recordQueueFocusTrace("init");
    document.addEventListener("visibilitychange", queueHealthVisibilityChanged);
    document.addEventListener("visibilitychange", checkOnWake);
    window.addEventListener("focus", checkOnWake);
    setInterval(() => { void switchQueueScopeIfNeeded(); }, 400);
  }

  function enqueueTextForCurrentScope(text, options = {}) {
    if (!state.initialized) {
      return { ok: false, message: tr("訊息佇列仍在載入，請稍候再試。", "The queue is still loading. Try again in a moment."), queuedAhead: 0 };
    }
    if (!queueScopeReadyForInput() || (!state.queue.length&&state.reloadRecoveryCandidate?.scope===state.scopeKey)) {
      void switchQueueScopeIfNeeded();
      return { ok: false, message: tr("聊天室正在切換，請稍候再試。", "The conversation is switching. Try again in a moment."), queuedAhead: state.queue.length };
    }
    const queuedAhead = state.queue.length;
    const added = addMessages([text], "", options);
    if (!added.length) {
      return {
        ok: false,
        message: state.lastError || tr("佇列已滿，最多 {max} 則。", "The queue is full. Maximum: {max} messages.", { max: state.maxQueue }),
        queuedAhead,
      };
    }
    requestAutoRun();
    return {
      ok: true,
      id: added[0].id,
      queuedAhead,
      queueLength: state.queue.length,
    };
  }

  window.__CQS_QUEUE_API__ = Object.freeze({
    openManager(tab="queue") {state.managerTab=normalizeManagerTab(tab);openManager(false);},
    enqueueText: enqueueTextForCurrentScope,
    async enqueueTextAsync(text, options = {}) {
      if (!(await ensureQueueScopeReadyForInput())) {
        return { ok: false, message: tr("聊天室切換尚未完成，請稍後再試。", "The conversation switch is not complete. Try again shortly."), queuedAhead: state.queue.length };
      }
      return enqueueTextForCurrentScope(text, options);
    },
    getStatus() {
      return {
        running: state.running,
        queueLength: state.queue.length,
        maxQueue: state.maxQueue,
        pausedReason: state.pausedReason,
        queueStartAt: state.queueStartAt,
        scopeKey: state.scopeKey,
        conversationId: getConversationId(),
      };
    },
    getDictationStatus() {
      return {
        active: Boolean(getActiveDictationControl()),
        finalizing: Boolean(state.dictationFinalizing),
        hasCommitControl: Boolean(getDictationCommitButton()),
        transcribing: Boolean(getTranscriptionIndicator()),
      };
    },
    getGenerationStatus() {
      const monitor = state.responseMonitor;
      return {
        active: Boolean(monitor.active),
        phase: monitor.active || monitor.pendingUser ? (hasBusyEvidence() ? "working" : "waiting") : "idle",
        startedAt: Number(monitor.cycleStartedAt) || 0,
        assistantSeen: Boolean(monitor.assistantSeen),
        pendingUser: Boolean(monitor.pendingUser),
        lastAssistantChangeAt: Number(monitor.lastAssistantChangeAt) || 0,
        lastCompletedAt: Number(monitor.lastCompletedAt) || 0,
      };
    },
  });

  registerContentRuntimeMessages();
  init();
})();
