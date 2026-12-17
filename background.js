(() => {
  const chromeWorker = globalThis.CQS_CHROME_WORKER === true;
  const api = chromeWorker ? globalThis.chrome : (globalThis.browser || globalThis.chrome);
  const tr = globalThis.CQS_I18N?.t || ((zhTW, _en, values = {}) => String(zhTW ?? "").replace(/\{([A-Za-z0-9_]+)\}/g, (match, key) => values?.[key] ?? match));
  if (!api?.runtime) return;

  const SETTINGS_KEY = "cqs_notification_settings_v1";
  const DEFAULT_SETTINGS = Object.freeze({
    enabled: false,
    desktop: true,
    sound: true,
    onlyWhenHidden: true,
  });
  const ARCHIVE_DEVICE_ID = (() => {
    try { return globalThis.crypto?.randomUUID?.() || `cqs-${Date.now()}-${Math.random().toString(16).slice(2)}`; }
    catch (_) { return `cqs-${Date.now()}-${Math.random().toString(16).slice(2)}`; }
  })();

  const LEGACY_QUEUE_KEY = "cqs_queue_sender_state_v4";
  const QUEUE_MIGRATION_KEY = "cqs_queue_sender_state_v5_migration";
  // Firefox can throttle hidden tab timers for much longer than 14 seconds.
  // Finite leases still allow recovery after a crash or discarded tab.
  const QUEUE_LEASE_TTL_MS = 180000;
  const LEGACY_QUEUE_LEASE_TTL_MS = 14000;
  const QUEUE_LEASE_STORAGE_KEY = "cqs_queue_sender_session_leases_v1";
  // One authoritative extension-private store, including across background restarts.
  const queueLeaseStorage = api.storage?.local;
  let leaseMigrationBlockUntil = 0;
  let leaseMutationChain = Promise.resolve();
  let legacyMigrationChain = Promise.resolve();
  // A newly created browser tab is not a continuation of an older tab with
  // the same numeric ID. Gate its first content-script handshake on isolation.
  const newTabIsolationTasks = new Map();

  // Wake hint independent of throttled content timers; never send prompts
  // or renew a lease on behalf of a tab.
  const QUEUE_WAKE_ALARM="cqs-queue-health-wake";
  const QUEUE_PROBE_KEY="cqs_queue_background_trace_v1:";
  let queueProbeWrites=Promise.resolve();
  // One persisted pending probe per tab, with bounded history. A later
  // alarm can detect missing replies even after the MV3 worker restarts.
  function appendQueueProbe(tabId,event) {
    const storage=api.storage?.local;
    if(!storage?.get || !storage?.set) return Promise.resolve();
    const key=QUEUE_PROBE_KEY+tabId;
    const run=queueProbeWrites.catch(()=>{}).then(async()=>{
      const data=(await storage.get(key))?.[key]||{};
      const events=Array.isArray(data.events)?data.events.slice(-179):[];
      let pending=Number(data.pending)||0;
      if(event.kind==="sent" || event.kind==="discarded" || event.kind==="loading") {
        if(pending) events.push({kind:"no-reply-by-next-alarm",atMs:event.atMs,probeAtMs:pending,elapsedMs:Math.max(0,event.atMs-pending)});
        pending=event.kind==="sent"?event.atMs:0;
      } else if(event.probeAtMs===pending) pending=0;
      events.push(event);
      await storage.set({[key]:{schema:"cqs.queue.background-trace.v1",pending,events:events.slice(-180)}});
    });
    queueProbeWrites=run.catch(()=>{});
    return queueProbeWrites;
  }
  async function wakeQueueTabs(scheduledAt=0) {
    if(!api.tabs?.query || !api.tabs?.sendMessage) return;
    let tabs;
    try {tabs=await api.tabs.query({url:["https://chatgpt.com/*","https://chat.openai.com/*"]});} catch (_) {return;}
    for(const tab of tabs||[]) {
      if(!Number.isInteger(tab.id) || tab.id<0) continue;
      const at=Date.now(),kind=tab.discarded?"discarded":tab.status==="loading"?"loading":"sent";
      await appendQueueProbe(tab.id,{kind,atMs:at,active:tab.active===true,alarmDelayMs:scheduledAt>0?Math.max(0,at-scheduledAt):null});
      if(kind!=="sent") continue;
      const id=tab.id;
      Promise.resolve().then(()=>api.tabs.sendMessage(id,{type:"CQS_QUEUE_HEALTH_WAKE",sentAt:at})).then(reply=>{
        const now=Date.now();
        return appendQueueProbe(id,{kind:reply?.ok===true?"ack":"invalid-reply",atMs:now,probeAtMs:at,elapsedMs:Math.max(0,now-at),
          queueActive:reply?.queueActive===true,focused:typeof reply?.focused==="boolean"?reply.focused:null,
          hidden:typeof reply?.hidden==="boolean"?reply.hidden:null});
      },()=>appendQueueProbe(id,{kind:"delivery-failed",atMs:Date.now(),probeAtMs:at,elapsedMs:Math.max(0,Date.now()-at)}));
    }
  }
  async function ensureQueueWakeAlarm() {
    if(!api.alarms?.create) return;
    try {
      if(api.alarms.get && await api.alarms.get(QUEUE_WAKE_ALARM)) return;
      await api.alarms.create(QUEUE_WAKE_ALARM,{delayInMinutes:1,periodInMinutes:1});
    } catch (_) {}
  }

  const SCHEDULE_STORAGE_KEY = "cqs_scheduled_messages_v1";
  const SCHEDULE_ALARM_PREFIX = "cqs-schedule:";
  const SCHEDULE_LATE_GRACE_MS = 2 * 60 * 1000;
  const SCHEDULE_MAX_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;
  let scheduleMutationChain = Promise.resolve();

  function makeToken() {
    try { return globalThis.crypto?.randomUUID?.() || `lease-${Date.now()}-${Math.random().toString(16).slice(2)}`; }
    catch (_) { return `lease-${Date.now()}-${Math.random().toString(16).slice(2)}`; }
  }

  function senderTabId(sender) {
    return Number.isInteger(sender?.tab?.id) ? sender.tab.id : -1;
  }

  function withQueueLeaseMutation(operation) {
    const run = leaseMutationChain
      .catch(() => undefined)
      .then(operation);
    leaseMutationChain = run.then(() => undefined, () => undefined);
    return run;
  }

  function normalizeStoredLeases(value, now = Date.now()) {
    const leases = {};
    let changed = false;
    const source = value && typeof value === "object" && value.leases && typeof value.leases === "object"
      ? value.leases
      : {};
    for (const [scopeKey, lease] of Object.entries(source)) {
      const tabId = Number(lease?.tabId);
      const token = String(lease?.token || "");
      const expiresAt = Number(lease?.expiresAt || 0);
      if (!scopeKey || !Number.isInteger(tabId) || tabId < 0 || !token || !Number.isFinite(expiresAt) || expiresAt <= now) {
        changed = true;
        continue;
      }
      leases[scopeKey] = { tabId, token, expiresAt };
    }
    if (Object.keys(leases).length !== Object.keys(source).length) changed = true;
    return { leases, changed };
  }

  async function readQueueLeaseState(now = Date.now()) {
    if (!queueLeaseStorage?.get || !queueLeaseStorage?.set) throw new Error("lease-storage-unavailable");
    const result = await queueLeaseStorage.get(QUEUE_LEASE_STORAGE_KEY);
    const stored = result?.[QUEUE_LEASE_STORAGE_KEY];
    const normalized = normalizeStoredLeases(stored, now);
    leaseMigrationBlockUntil = Number(stored?.blockedUntil) || 0;
    if (stored?.version !== 2) {
      // Import any still-live locks from the old session store exactly once.
      // If it cannot be read, wait out the old lease TTL; never use two
      // competing lock stores or discard an active owner.
      try {
        if (api.storage?.session?.get) {
          const old = await api.storage.session.get(QUEUE_LEASE_STORAGE_KEY);
          for (const [scope, lease] of Object.entries(normalizeStoredLeases(old?.[QUEUE_LEASE_STORAGE_KEY], now).leases)) {
            const prior = normalized.leases[scope];
            if (prior && (prior.tabId !== lease.tabId || prior.token !== lease.token)) {
              leaseMigrationBlockUntil = Math.max(leaseMigrationBlockUntil, prior.expiresAt, lease.expiresAt);
            }
            if (!prior || prior.expiresAt < lease.expiresAt) normalized.leases[scope] = lease;
          }
        }
      } catch (_) {
        leaseMigrationBlockUntil = Math.max(leaseMigrationBlockUntil, Date.now() + LEGACY_QUEUE_LEASE_TTL_MS);
      }
      await writeQueueLeaseState(normalized.leases);
    }
    return normalized;
  }

  async function writeQueueLeaseState(leases) {
    if (!queueLeaseStorage?.set) throw new Error("queue-lease-storage-unavailable");
    await queueLeaseStorage.set({
      [QUEUE_LEASE_STORAGE_KEY]: {
        version: 2,
        updatedAt: Date.now(),
        blockedUntil: leaseMigrationBlockUntil,
        leases,
      },
    });
  }

  // Reclaim a stale owner only with explicit missing-tab evidence. A live
  // tab on a different route can legitimately hold a rollover source lock.
  async function inspectLeaseOwner(existing,scopeKey) {
    const ownerTabId=existing.tabId;
    if(!api.tabs?.get) return {ownerTabId,ownerState:"unknown"};
    try {
      const tab=await api.tabs.get(ownerTabId);
      let ownerState="open-route-unknown";
      if(tab?.id===ownerTabId && typeof tab.url==="string") {
        try {
          const u=new URL(tab.url);
          const trusted=u.origin==="https://chatgpt.com"||u.origin==="https://chat.openai.com";
          const id=trusted?u.pathname.match(/(?:^|\/)c\/([A-Za-z0-9_-]{8,})(?:\/|$)/)?.[1]:"";
          const actual=trusted?(id?"conversation:"+id:"draft-tab:"+ownerTabId):"";
          ownerState=actual===scopeKey?"open-same-scope":"open-other-route";
        } catch (_) {}
      }
      return {ownerTabId,ownerState};
    } catch(error) {
      const msg=String(error?.message||"").trim();
      const missing=new RegExp("^(?:Invalid tab ID|No tab with id):\\s*"+ownerTabId+"\\.?$","i").test(msg);
      return {ownerTabId,ownerState:missing?"closed":"unknown"};
    }
  }

  function acquireQueueLease(message, sender) {
    return withQueueLeaseMutation(async () => {
      const scopeKey = String(message?.scopeKey || "").trim();
      const tabId = senderTabId(sender);
      if (!scopeKey || tabId < 0) return { ok: false, reason: "invalid-context", retryAfterMs: 3000 };
      const now = Date.now();
      const { leases } = await readQueueLeaseState(now);
      if (leaseMigrationBlockUntil > now) return {ok:false,reason:"lease-migration-wait",retryAfterMs:leaseMigrationBlockUntil-now};
      let existing = leases[scopeKey];
      let recoveredClosedOwner=false;
      if (existing && existing.tabId !== tabId) {
        const owner=await inspectLeaseOwner(existing,scopeKey);
        if(owner.ownerState==="closed") {
          delete leases[scopeKey];existing=null;recoveredClosedOwner=true;
        } else return {
          ok: false,reason:"owned-by-another-tab",...owner,
          retryAfterMs: Math.max(1000, existing.expiresAt - Date.now()),
          ownerRemainingMs: Math.max(0,existing.expiresAt-Date.now()),
        };
      }
      const token = existing?.token || makeToken();
      const expiresAt = Date.now() + QUEUE_LEASE_TTL_MS;
      leases[scopeKey] = { tabId, token, expiresAt };
      await writeQueueLeaseState(leases);
      return { ok: true, token, expiresAt, recoveredClosedOwner };
    });
  }

  function renewQueueLease(message, sender) {
    return withQueueLeaseMutation(async () => {
      const scopeKey = String(message?.scopeKey || "").trim();
      const token = String(message?.token || "");
      const tabId = senderTabId(sender);
      const now = Date.now();
      const { leases } = await readQueueLeaseState(now);
      const existing = leases[scopeKey];
      if (!existing || existing.tabId !== tabId || existing.token !== token) {
        return { ok: false, reason: "lease-lost" };
      }
      const expiresAt = now + QUEUE_LEASE_TTL_MS;
      leases[scopeKey] = { ...existing, expiresAt };
      await writeQueueLeaseState(leases);
      return { ok: true, expiresAt };
    });
  }

  function releaseQueueLease(message, sender) {
    return withQueueLeaseMutation(async () => {
      const scopeKey = String(message?.scopeKey || "").trim();
      const token = String(message?.token || "");
      const tabId = senderTabId(sender);
      const { leases, changed } = await readQueueLeaseState();
      const existing = leases[scopeKey];
      if (existing && existing.tabId === tabId && existing.token === token) {
        delete leases[scopeKey];
        await writeQueueLeaseState(leases);
      } else if (changed) {
        await writeQueueLeaseState(leases);
      }
      return { ok: true };
    });
  }

  function transferQueueLease(message, sender) {
    return withQueueLeaseMutation(async () => {
      const fromScopeKey = String(message?.fromScopeKey || "").trim();
      const toScopeKey = String(message?.toScopeKey || "").trim();
      const token = String(message?.token || "");
      const tabId = senderTabId(sender);
      if (!fromScopeKey || !toScopeKey || tabId < 0) return { ok: false, reason: "invalid-context" };
      const now = Date.now();
      const { leases } = await readQueueLeaseState(now);
      const existing = leases[fromScopeKey];
      const target = leases[toScopeKey];
      if (!existing || existing.tabId !== tabId || existing.token !== token) return { ok: false, reason: "lease-lost" };
      if (target && target.tabId !== tabId) return { ok: false, reason: "target-owned" };
      const snapshot=message?.snapshot;
      let queueMove=null;
      if (snapshot!==undefined) {
        if (fromScopeKey!=="draft-tab:"+tabId || !/^conversation:[A-Za-z0-9_-]{8,}$/.test(toScopeKey)
          ||snapshot?.scopeKey!==toScopeKey||snapshot.queue?.[0]?.status!=="awaiting-response"||!snapshot.queue[0].submission?.acceptedUserKey) return {ok:false,reason:"invalid-context"};
        const sourceKey="cqs_queue_sender_state_v5:"+encodeURIComponent(fromScopeKey);
        const targetKey="cqs_queue_sender_state_v5:"+encodeURIComponent(toScopeKey);
        const stored=await queueLeaseStorage.get([sourceKey,targetKey]);
        const source=stored[sourceKey],destination=stored[targetKey];
        if (!source||source.scopeKey!==fromScopeKey||JSON.stringify(source.queue)!==JSON.stringify(snapshot.queue)
          ||source.newConversationMessage!==snapshot.newConversationMessage||source.queueStartAt!==snapshot.queueStartAt
           ||(source.autoStopEnabled===true)!==(snapshot.autoStopEnabled===true)
           ||(source.useCurrentModel===true)!==(snapshot.useCurrentModel===true)) return {ok:false,reason:"invalid-context"};
        if (destination&&(destination.queue?.length||destination.newConversationMessage||destination.autoStopEnabled===true||destination.useCurrentModel===true||destination.pausedReason==="condition-met"||destination.queueStartAt||destination.rolloverId||destination.rolloverDraft?.id)) return {ok:false,reason:"target-owned"};
        queueMove={[sourceKey]:null,[targetKey]:snapshot};
      }
      const expiresAt = now + QUEUE_LEASE_TTL_MS;
      delete leases[fromScopeKey];
      leases[toScopeKey] = { tabId, token, expiresAt };
      if(queueMove) {
        await queueLeaseStorage.set({...queueMove,[QUEUE_LEASE_STORAGE_KEY]:{version:2,updatedAt:Date.now(),blockedUntil:leaseMigrationBlockUntil,leases}});
      } else await writeQueueLeaseState(leases);
      return { ok: true, expiresAt };
    });
  }

  function saveQueueUnderLease(message, sender) {
    return withQueueLeaseMutation(async () => {
      const scopeKey = String(message?.scopeKey || "");
      const token = String(message?.token || "");
      const tabId = senderTabId(sender);
      const snapshot = message?.snapshot;
      if (!/^(?:conversation:[A-Za-z0-9_-]{8,}|draft-tab:\d+)$/.test(scopeKey) || tabId < 0 || !token
        || !snapshot || snapshot.scopeKey !== scopeKey || !Array.isArray(snapshot.queue)
        || (scopeKey.startsWith("draft-tab:") && scopeKey !== "draft-tab:" + tabId)) {
        return {ok:false,reason:"invalid-context"};
      }
      const {leases} = await readQueueLeaseState();
      const owner = leases[scopeKey];
      if (!owner || owner.tabId !== tabId || owner.token !== token || owner.expiresAt <= Date.now()) {
        return {ok:false,reason:"lease-lost"};
      }
      // Serialize queue commits with acquire/renew/release. An expired owner
      // must never overwrite a successor's durable state.
      await queueLeaseStorage.set({["cqs_queue_sender_state_v5:" + encodeURIComponent(scopeKey)]:snapshot});
      return {ok:true};
    });
  }

  function releaseQueueLeasesForTab(tabId) {
    return withQueueLeaseMutation(async () => {
      if (!Number.isInteger(tabId) || tabId < 0) return;
      const { leases, changed } = await readQueueLeaseState();
      let removed = false;
      for (const [scopeKey, lease] of Object.entries(leases)) {
        if (lease?.tabId === tabId) {
          delete leases[scopeKey];
          removed = true;
        }
      }
      if (removed || changed) await writeQueueLeaseState(leases);
    });
  }

  async function isolateNewTabQueue(tabId) {
    const draftScope="draft-tab:"+tabId;
    const draftKey="cqs_queue_sender_state_v5:"+encodeURIComponent(draftScope);
    const journalKey="cqs_rollover_tab_v1:"+tabId;
    await withQueueLeaseMutation(async()=>{
      const saved=await queueLeaseStorage.get([draftKey,journalKey]);
      const draft=saved?.[draftKey],journal=saved?.[journalKey];
      if(draft!=null || journal!=null) {
        // Keep a recovery copy, but never expose orphaned prompts to a new tab.
        const archiveKey="cqs_orphaned_tab_queue_v1:"+tabId+":"+makeToken();
        await queueLeaseStorage.set({[archiveKey]:{tabId,archivedAt:Date.now(),draft:draft??null,journal:journal??null},
          [draftKey]:null,[journalKey]:null});
      }
      const {leases,changed}=await readQueueLeaseState();
      let removed=false;
      for(const [key,lease] of Object.entries(leases)) {
        if(lease.tabId===tabId) {delete leases[key];removed=true;}
      }
      if(removed||changed) await writeQueueLeaseState(leases);
    });
    await withScheduleMutation(async()=>{
      const raw=(await queueLeaseStorage.get(SCHEDULE_STORAGE_KEY))?.[SCHEDULE_STORAGE_KEY];
      if(!Array.isArray(raw?.items)) return;
      const orphaned=raw.items.filter(item=>item?.scopeKey===draftScope);
      if(!orphaned.length) return;
      const archiveKey="cqs_orphaned_tab_schedule_v1:"+tabId+":"+makeToken();
      await queueLeaseStorage.set({[archiveKey]:{tabId,archivedAt:Date.now(),items:orphaned},
        [SCHEDULE_STORAGE_KEY]:{...raw,updatedAt:Date.now(),items:raw.items.filter(item=>item?.scopeKey!==draftScope)}});
      for(const item of orphaned) {
        try {await api.alarms?.clear?.(scheduleAlarmName(item.id));} catch (_) {}
      }
    });
  }

  function beginNewTabIsolation(tabId) {
    if(!Number.isInteger(tabId)||tabId<0) return Promise.resolve(false);
    const task=isolateNewTabQueue(tabId).then(()=>true,()=>false);
    newTabIsolationTasks.set(tabId,task);
    return task;
  }

  async function getQueueTabContext(sender) {
    const tabId=senderTabId(sender);
    if(tabId<0 || (sender.frameId!=null&&sender.frameId!==0)) return {tabId:-1};
    const pending=newTabIsolationTasks.get(tabId);
    if(pending && !(await pending)) {
      const retry=newTabIsolationTasks.get(tabId)===pending
        ?beginNewTabIsolation(tabId):newTabIsolationTasks.get(tabId);
      if(!retry || !(await retry)) return {tabId:-1};
    }
    return {tabId};
  }

  function legacyQueueMatchesConversation(legacy,conversationId) {
    if(!legacy || !conversationId) return false;
    const identities=[];
    if(legacy.scopeKey) {
      if(!String(legacy.scopeKey).startsWith("conversation:")) return false;
      identities.push(String(legacy.scopeKey).slice("conversation:".length));
    }
    if(legacy.conversationId) identities.push(String(legacy.conversationId));
    if(legacy.savedPath) {
      const match=String(legacy.savedPath).match(/(?:^|\/)c\/([A-Za-z0-9_-]{8,})(?:\/|$)/);
      if(!match) return false;
      identities.push(match[1]);
    }
    return identities.length>0 && identities.every(id=>id===conversationId);
  }

  function claimLegacyQueue(message, sender) {
    const storageKey = String(message?.storageKey || "").trim();
    const scopeKey = String(message?.scopeKey || "").trim();
    const conversationId=conversationIdFromUrl(sender?.tab?.url);
    const origin=trustedChatOrigin(sender?.tab?.url);
    if(senderTabId(sender)<0 || (sender.frameId!=null&&sender.frameId!==0) || !origin
      || (sender.url && (trustedChatOrigin(sender.url)!==origin || conversationIdFromUrl(sender.url)!==conversationId))
      || !conversationId || scopeKey!=="conversation:"+conversationId
      || storageKey!=="cqs_queue_sender_state_v5:"+encodeURIComponent(scopeKey)) return Promise.resolve({migrated:false});

    legacyMigrationChain = legacyMigrationChain
      .catch(() => undefined)
      .then(async () => {
        const result = await api.storage.local.get([LEGACY_QUEUE_KEY, QUEUE_MIGRATION_KEY, storageKey]);
        const legacy = result?.[LEGACY_QUEUE_KEY];
        const migrated = result?.[QUEUE_MIGRATION_KEY];
        const target = result?.[storageKey];
        // Unbound v4 queues stay preserved; a new chat must never claim a
        // global queue merely because it initialized first.
        if (target?.queue?.length || migrated || !legacy?.queue?.length
          || !legacyQueueMatchesConversation(legacy,conversationId)) return { migrated: false };
        await api.storage.local.set({
          [storageKey]: {
            ...legacy,
            schemaVersion: 5,
            scopeKey,
            migratedFrom: LEGACY_QUEUE_KEY,
          },
          [QUEUE_MIGRATION_KEY]: {
            migratedAt: Date.now(),
            scopeKey,
            storageKey,
          },
        });
        await api.storage.local.remove(LEGACY_QUEUE_KEY);
        return { migrated: true };
      });
    return legacyMigrationChain;
  }

  async function storageGet(key) {
    try {
      const result = await api.storage.local.get(key);
      return result?.[key];
    } catch (_) {
      return undefined;
    }
  }

  async function getSettings() {
    const saved = await storageGet(SETTINGS_KEY);
    return {
      ...DEFAULT_SETTINGS,
      ...(saved && typeof saved === "object" ? saved : {}),
    };
  }

  async function hasNotificationsPermission() {
    try {
      return await api.permissions.contains({ permissions: ["notifications"] });
    } catch (_) {
      return false;
    }
  }

  function notificationId(tabId) {
    const safeTabId = Number.isInteger(tabId) ? tabId : -1;
    return `cqs-response-${safeTabId}-${Date.now()}`;
  }

  async function createCompletionNotification(payload = {}, sender = null) {
    const settings = await getSettings();
    if (!settings.enabled || !settings.desktop) return { shown: false, reason: "disabled" };
    if (!(await hasNotificationsPermission())) return { shown: false, reason: "permission" };

    const tabId = Number.isInteger(payload.tabId) ? payload.tabId : sender?.tab?.id;
    const title = String(payload.title || tr("ChatGPT 回覆完成", "ChatGPT response complete")).slice(0, 80);
    const message = String(payload.message || tr("ChatGPT 已完成這次回覆。", "ChatGPT has finished this response.")).replace(/\s+/g, " ").trim().slice(0, 240);
    const id = notificationId(tabId);

    if (!api.notifications?.create) return { shown: false, reason: "unavailable" };
    try {
      await api.notifications.create(id, {
        type: "basic",
        iconUrl: api.runtime.getURL("icons/icon-128.png"),
        title,
        message: message || tr("ChatGPT 已完成這次回覆。", "ChatGPT has finished this response."),
      });
      return { shown: true, id };
    } catch (error) {
      console.error("[CQS] notification failed", error);
      return { shown: false, reason: "error" };
    }
  }

  async function createTestNotification() {
    if (!(await hasNotificationsPermission())) return { shown: false, reason: "permission" };
    if (!api.notifications?.create) return { shown: false, reason: "unavailable" };
    try {
      const id = notificationId(-1);
      await api.notifications.create(id, {
        type: "basic",
        iconUrl: api.runtime.getURL("icons/icon-128.png"),
        title: "ChatGPT Queue Sender",
        message: tr("測試成功：之後 ChatGPT 回覆完成時會顯示提醒。", "Test successful. Future completed ChatGPT responses will show an alert."),
      });
      return { shown: true, id };
    } catch (error) {
      console.error("[CQS] test notification failed", error);
      return { shown: false, reason: "error" };
    }
  }


  function withScheduleMutation(operation) {
    const run = scheduleMutationChain
      .catch(() => undefined)
      .then(operation);
    scheduleMutationChain = run.then(() => undefined, () => undefined);
    return run;
  }

  function scheduleAlarmName(id) {
    return `${SCHEDULE_ALARM_PREFIX}${String(id || "")}`;
  }

  function normalizeScheduleItem(value) {
    if (!value || typeof value !== "object") return null;
    const id = String(value.id || "").trim();
    const text = String(value.text || "").trim();
    const scopeKey = String(value.scopeKey || "").trim();
    const scheduledAt = Number(value.scheduledAt || 0);
    const createdAt = Number(value.createdAt || 0);
    const tabId = Number(value.tabId);
    const status = value.status === "firing" ? "firing" : "scheduled";
    if (!id || !text || !scopeKey || !Number.isFinite(scheduledAt) || scheduledAt <= 0 || !Number.isInteger(tabId) || tabId < 0) return null;
    return {
      id,
      text: text.slice(0, 120000),
      scopeKey,
      conversationId: String(value.conversationId || "").trim(),
      scheduledAt,
      createdAt: Number.isFinite(createdAt) && createdAt > 0 ? createdAt : Date.now(),
      tabId,
      url: String(value.url || "").slice(0, 2048),
      title: String(value.title || "").slice(0, 180),
      timeZone: String(value.timeZone || "").slice(0, 120),
      status,
      firingAt: Number(value.firingAt || 0),
    };
  }

  async function readScheduledItems() {
    const raw = await storageGet(SCHEDULE_STORAGE_KEY);
    const source = Array.isArray(raw?.items) ? raw.items : [];
    const items = source.map(normalizeScheduleItem).filter(Boolean);
    return { items, changed: items.length !== source.length };
  }

  async function writeScheduledItems(items) {
    await api.storage.local.set({
      [SCHEDULE_STORAGE_KEY]: {
        version: 1,
        updatedAt: Date.now(),
        items,
      },
    });
  }

  function conversationIdFromUrl(value) {
    try {
      const url = new URL(String(value || ""));
      const match = url.pathname.match(/(?:^|\/)c\/([A-Za-z0-9_-]{8,})(?:\/|$)/);
      return match?.[1] || "";
    } catch (_) {
      return "";
    }
  }

  function isChatGptPageUrl(value) {
    try {
      const url = new URL(String(value || ""));
      const host = url.hostname.toLowerCase();
      return url.protocol === "https:" && (host === "chatgpt.com" || host === "chat.openai.com");
    } catch (_) {
      return false;
    }
  }

  function scheduleMatchesTab(item, tab) {
    if (!item || !tab || !Number.isInteger(tab.id) || !isChatGptPageUrl(tab.url)) return false;
    if (item.scopeKey.startsWith("conversation:")) {
      return conversationIdFromUrl(tab.url) === String(item.conversationId || item.scopeKey.slice("conversation:".length));
    }
    if (item.scopeKey.startsWith("draft-tab:")) {
      return tab.id === item.tabId && !conversationIdFromUrl(tab.url);
    }
    return false;
  }

  function schedulePreview(text, max = 90) {
    const value = String(text || "").replace(/\s+/g, " ").trim();
    return value.length <= max ? value : `${value.slice(0, Math.max(1, max - 1))}…`;
  }

  function scheduleNotificationId(kind, tabId) {
    return `cqs-schedule-${kind}-${Number.isInteger(tabId) ? tabId : -1}-${Date.now()}`;
  }

  async function createScheduleNotification(kind, item, tabId, detail = "") {
    if (!api.notifications?.create) return { shown: false, reason: "unavailable" };
    const preview = schedulePreview(item?.text);
    const title = kind === "success"
      ? tr("定時訊息已送出", "Scheduled message sent")
      : kind === "failed"
        ? tr("定時訊息發送失敗", "Scheduled message failed")
        : tr("定時發送已觸發", "Scheduled send triggered");
    const message = kind === "success"
      ? tr("已成功送出：{preview}", "Sent successfully: {preview}", { preview })
      : kind === "failed"
        ? tr("未能送出：{reason}", "Could not send: {reason}", { reason: String(detail || tr("未知原因", "Unknown reason")).slice(0, 180) })
        : tr("時間已到，正在嘗試送出：{preview}", "The scheduled time has arrived. Sending: {preview}", { preview });
    const id = scheduleNotificationId(kind, tabId);
    try {
      await api.notifications.create(id, {
        type: "basic",
        iconUrl: api.runtime.getURL("icons/icon-128.png"),
        title,
        message: String(message).slice(0, 240),
      });
      return { shown: true, id };
    } catch (error) {
      console.error("[CQS] scheduled notification failed", error);
      return { shown: false, reason: "error" };
    }
  }

  async function createScheduledMessage(message, sender) {
    if (!api.alarms?.create) return { ok: false, reason: "alarms-unavailable" };
    const tabId = senderTabId(sender);
    const text = String(message?.text || "").trim();
    const scopeKey = String(message?.scopeKey || "").trim();
    const scheduledAt = Number(message?.scheduledAt || 0);
    const now = Date.now();
    if (tabId < 0 || !text || !scopeKey) return { ok: false, reason: "invalid-context" };
    if (!Number.isFinite(scheduledAt) || scheduledAt < now + 5000) return { ok: false, reason: "time-too-soon" };
    if (scheduledAt > now + SCHEDULE_MAX_AHEAD_MS) return { ok: false, reason: "time-too-far" };
    if (scopeKey.startsWith("draft-tab:") && scopeKey !== `draft-tab:${tabId}`) return { ok: false, reason: "scope-mismatch" };

    const conversationId = scopeKey.startsWith("conversation:")
      ? scopeKey.slice("conversation:".length)
      : "";
    const id = makeToken();
    const item = normalizeScheduleItem({
      id,
      text,
      scopeKey,
      conversationId,
      scheduledAt,
      createdAt: now,
      tabId,
      url: String(sender?.tab?.url || message?.url || ""),
      title: String(sender?.tab?.title || ""),
      timeZone: String(message?.timeZone || ""),
      status: "scheduled",
    });
    if (!item) return { ok: false, reason: "invalid-item" };

    return withScheduleMutation(async () => {
      const { items } = await readScheduledItems();
      items.push(item);
      await writeScheduledItems(items);
      try {
        await api.alarms.create(scheduleAlarmName(id), { when: scheduledAt });
      } catch (error) {
        await writeScheduledItems(items.filter((entry) => entry.id !== id));
        console.error("[CQS] failed to create scheduled alarm", error);
        return { ok: false, reason: "alarm-create-failed" };
      }
      return { ok: true, item };
    });
  }

  async function listScheduledMessages(message, sender) {
    const requestedScope = String(message?.scopeKey || "").trim();
    const tabId = senderTabId(sender);
    const { items } = await readScheduledItems();
    return {
      ok: true,
      items: items
        .filter((item) => !requestedScope || item.scopeKey === requestedScope)
        .filter((item) => item.status === "scheduled" || (item.status === "firing" && item.tabId === tabId))
        .sort((a, b) => a.scheduledAt - b.scheduledAt),
    };
  }

  async function cancelScheduledMessage(message) {
    const id = String(message?.id || "").trim();
    const requestedScope = String(message?.scopeKey || "").trim();
    if (!id) return { ok: false, reason: "invalid-id" };
    return withScheduleMutation(async () => {
      const { items } = await readScheduledItems();
      const item = items.find((entry) => entry.id === id);
      if (!item) return { ok: false, reason: "not-found" };
      if (requestedScope && item.scopeKey !== requestedScope) return { ok: false, reason: "scope-mismatch" };
      if (item.status === "firing") return { ok: false, reason: "already-firing" };
      try { await api.alarms?.clear?.(scheduleAlarmName(id)); } catch (_) {}
      await writeScheduledItems(items.filter((entry) => entry.id !== id));
      return { ok: true };
    });
  }

  async function transferScheduledScope(message, sender) {
    const fromScopeKey = String(message?.fromScopeKey || "").trim();
    const toScopeKey = String(message?.toScopeKey || "").trim();
    const tabId = senderTabId(sender);
    if (!fromScopeKey || !toScopeKey || tabId < 0) return { ok: false, reason: "invalid-context" };
    return withScheduleMutation(async () => {
      const { items } = await readScheduledItems();
      let changed = false;
      for (const item of items) {
        if (item.tabId !== tabId || item.scopeKey !== fromScopeKey || item.status !== "scheduled") continue;
        item.scopeKey = toScopeKey;
        item.conversationId = toScopeKey.startsWith("conversation:") ? toScopeKey.slice("conversation:".length) : "";
        item.url = String(sender?.tab?.url || item.url || "");
        changed = true;
      }
      if (changed) await writeScheduledItems(items);
      return { ok: true, changed };
    });
  }

  async function findScheduleTargetTab(item) {
    try {
      const pending=newTabIsolationTasks.get(item.tabId);
      if(pending && item.scopeKey.startsWith("draft-tab:")) {
        if(!(await pending)) return null;
        const {items}=await readScheduledItems();
        if(!items.some(current=>current.id===item.id&&current.scopeKey===item.scopeKey)) return null;
      }
      const exact = await api.tabs?.get?.(item.tabId);
      if (scheduleMatchesTab(item, exact)) return exact;
    } catch (_) {}

    if (!item.conversationId || !api.tabs?.query) return null;
    try {
      const tabs = await api.tabs.query({
        url: [
          "https://chatgpt.com/*",
          "https://chat.openai.com/*",
        ],
      });
      return tabs.find((tab) => scheduleMatchesTab(item, tab)) || null;
    } catch (_) {
      return null;
    }
  }

  async function removeScheduledItem(id) {
    return withScheduleMutation(async () => {
      const { items } = await readScheduledItems();
      await writeScheduledItems(items.filter((item) => item.id !== id));
    });
  }

  async function failScheduledItem(item, detail, tabId = item?.tabId) {
    try { await api.alarms?.clear?.(scheduleAlarmName(item?.id)); } catch (_) {}
    await removeScheduledItem(item?.id);
    await createScheduleNotification("failed", item, Number.isInteger(tabId) ? tabId : item?.tabId, detail);
    return { ok: false, reason: detail };
  }

  async function fireScheduledItem(id) {
    let item = null;
    const claim = await withScheduleMutation(async () => {
      const { items } = await readScheduledItems();
      item = items.find((entry) => entry.id === id) || null;
      if (!item) return { ok: false, reason: "not-found" };
      if (item.status === "firing") return { ok: false, reason: "already-firing" };
      item.status = "firing";
      item.firingAt = Date.now();
      await writeScheduledItems(items);
      return { ok: true };
    });
    if (!claim.ok || !item) return claim;

    const lateness = Date.now() - item.scheduledAt;
    if (lateness > SCHEDULE_LATE_GRACE_MS) {
      return failScheduledItem(item, tr("已錯過排定時間超過 2 分鐘，為避免延遲誤送，本次不再補送。", "The scheduled time was missed by more than 2 minutes. It was not sent late."));
    }

    const targetTab = await findScheduleTargetTab(item);
    if (!targetTab?.id) {
      return failScheduledItem(item, tr("找不到仍停留在目標聊天室的 ChatGPT 分頁。", "No open ChatGPT tab is still on the target conversation."));
    }

    await createScheduleNotification("start", item, targetTab.id);

    let response;
    try {
      response = await api.tabs.sendMessage(targetTab.id, {
        type: "CQS_SCHEDULE_FIRE",
        scheduleId: item.id,
        text: item.text,
        scopeKey: item.scopeKey,
        scheduledAt: item.scheduledAt,
      });
    } catch (error) {
      console.error("[CQS] scheduled send message failed", error);
      return failScheduledItem(item, tr("無法連線到目標 ChatGPT 分頁，可能已被卸載、重新整理或關閉。", "The target ChatGPT tab could not be reached. It may have been unloaded, refreshed, or closed."), targetTab.id);
    }

    if (!response?.ok) {
      return failScheduledItem(
        item,
        String(response?.message || tr("ChatGPT 頁面拒絕了這次定時發送。", "The ChatGPT page rejected the scheduled send.")),
        targetTab.id,
      );
    }

    await removeScheduledItem(item.id);
    await createScheduleNotification("success", item, targetTab.id);
    return { ok: true, submittedAt: Number(response.submittedAt) || Date.now() };
  }

  async function syncScheduledAlarms() {
    if (!api.alarms?.create) return;
    const { items, changed } = await readScheduledItems();
    if (changed) await writeScheduledItems(items);

    let existing = [];
    try { existing = await api.alarms.getAll(); } catch (_) {}
    const existingNames = new Set(existing.map((alarm) => String(alarm?.name || "")));
    const wantedNames = new Set();
    const now = Date.now();
    const due = [];
    const interrupted = [];
    const missed = [];

    for (const item of items) {
      const name = scheduleAlarmName(item.id);
      wantedNames.add(name);
      if (item.status === "firing") {
        interrupted.push(item);
        continue;
      }
      if (item.scheduledAt > now) {
        if (!existingNames.has(name)) {
          try { await api.alarms.create(name, { when: item.scheduledAt }); } catch (error) { console.error("[CQS] alarm restore failed", error); }
        }
      } else if (now - item.scheduledAt <= SCHEDULE_LATE_GRACE_MS) {
        due.push(item.id);
      } else {
        missed.push(item);
      }
    }

    for (const alarm of existing) {
      const name = String(alarm?.name || "");
      if (name.startsWith(SCHEDULE_ALARM_PREFIX) && !wantedNames.has(name)) {
        try { await api.alarms.clear(name); } catch (_) {}
      }
    }

    for (const item of interrupted) {
      await failScheduledItem(item, tr("Firefox 背景程序在發送途中重新啟動。為避免重複送出，本次不自動重試。", "The Firefox background process restarted during sending. It was not retried to avoid a duplicate."));
    }
    for (const item of missed) {
      await failScheduledItem(item, tr("Firefox 未能在排定時間附近執行，已超過 2 分鐘容許範圍，本次未送出。", "Firefox could not run near the scheduled time. The 2-minute grace window expired, so it was not sent."));
    }
    for (const itemId of due) {
      void fireScheduledItem(itemId);
    }
  }


  function isAllowedArchiveUrl(value) {
    try {
      const url = new URL(String(value || ""));
      if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
      const host = url.hostname.toLowerCase();
      return host === "chatgpt.com"
        || host.endsWith(".chatgpt.com")
        || host === "openai.com"
        || host.endsWith(".openai.com")
        || host === "oaiusercontent.com"
        || host.endsWith(".oaiusercontent.com");
    } catch (_) {
      return false;
    }
  }

  function trustedChatOrigin(value) {
    try {
      const url = new URL(value);
      return ["https://chatgpt.com", "https://chat.openai.com"].includes(url.origin)
        && !url.username && !url.password ? url.origin : "";
    } catch (_) { return ""; }
  }

  function boundArchiveMessage(message, sender) {
    const origin = trustedChatOrigin(sender?.url || sender?.tab?.url || "");
    const tabOrigin = trustedChatOrigin(sender?.tab?.url || "");
    if (!origin || origin !== tabOrigin || (sender?.frameId != null && sender.frameId !== 0)) throw new Error("Invalid archive sender");
    if (message?.origin && message.origin !== origin) throw new Error("Archive origin mismatch");
    return { ...message, origin };
  }

  function archiveAuthHeaders(accessToken, accountId = "", accept = "*/*") {
    const headers = {
      accept,
      "Oai-Device-Id": ARCHIVE_DEVICE_ID,
      "Oai-Language": globalThis.CQS_I18N?.isEnglish ? "en-US" : "zh-TW",
    };
    if (accessToken) headers.authorization = `Bearer ${accessToken}`;
    if (accountId) headers["chatgpt-account-id"] = accountId;
    return headers;
  }

  function resolvedDownloadHeaders(downloadUrl, origin, accessToken, accountId) {
    try {
      if (trustedChatOrigin(origin) && new URL(downloadUrl).origin === origin) {
        return archiveAuthHeaders(accessToken, accountId);
      }
    } catch (_) {}
    // Never forward the ChatGPT bearer token to a signed CDN URL.
    return { accept: "*/*" };
  }

  function metadataCandidates(message) {
    const rawFileId = String(message?.fileId || "").trim();
    const fileId = rawFileId ? encodeURIComponent(rawFileId) : "";
    const conversationId = encodeURIComponent(String(message?.conversationId || "").trim());
    const messageId = String(message?.messageId || "").trim();
    const sandboxPaths = [message?.sandboxPath, ...(Array.isArray(message?.sandboxPaths) ? message.sandboxPaths : [])]
      .map((value) => String(value || "").trim())
      .filter((value, index, array) => value && array.indexOf(value) === index);
    const role = message?.role === "user" ? "user" : "assistant";
    const origin = String(message?.origin || "https://chatgpt.com").replace(/\/$/, "");
    const candidates = [];
    const add = (label, url, options = {}) => candidates.push({ label, url, options });

    if (messageId && conversationId) {
      sandboxPaths.forEach((sandboxPath, index) => {
        const params = new URLSearchParams({ message_id: messageId, sandbox_path: sandboxPath });
        add(index ? `interpreter-${index + 1}` : "interpreter", `${origin}/backend-api/conversation/${conversationId}/interpreter/download?${params}`);
      });
    }

    if (fileId) add("files-download", `${origin}/backend-api/files/download/${fileId}`);
    if (fileId && role === "user") {
      add("uploaded", `${origin}/backend-api/files/${fileId}/uploaded`, {
        method: "POST",
        body: "{}",
        headers: { "content-type": "application/json" },
      });
    }
    if (fileId && conversationId) {
      add("conversation-attachment", `${origin}/backend-api/conversation/${conversationId}/attachment/${fileId}/download`);
    }
    if (fileId) add("file-download", `${origin}/backend-api/files/${fileId}/download`);
    if (fileId && role !== "user") {
      add("uploaded", `${origin}/backend-api/files/${fileId}/uploaded`, {
        method: "POST",
        body: "{}",
        headers: { "content-type": "application/json" },
      });
    }
    if (fileId && conversationId) {
      add("legacy-download", `${origin}/backend-api/files/download/${fileId}?conversation_id=${conversationId}&inline=false`);
    }
    return candidates;
  }

  function parseMetadataDownloadUrl(info, origin) {
    const raw = String(info?.download_url || info?.downloadUrl || info?.url || "").trim();
    try { return raw ? new URL(raw, origin).href : ""; } catch (_) { return ""; }
  }

  async function tryMetadataCandidate(candidate, context, signal) {
    if (!trustedChatOrigin(context.origin) || new URL(candidate.url).origin !== context.origin) throw new Error("Untrusted metadata origin");
    const response = await fetch(candidate.url, {
      method: candidate.options?.method || "GET",
      body: candidate.options?.body,
      credentials: "include",
      redirect: "error",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      headers: {
        ...archiveAuthHeaders(context.accessToken, context.accountId, "application/json"),
        ...(candidate.options?.headers || {}),
      },
      signal,
    });
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    let info;
    try { info = await response.json(); } catch (_) { throw new Error(tr("下載資訊不是 JSON", "Download metadata is not valid JSON")); }
    const downloadUrl = parseMetadataDownloadUrl(info, context.origin);
    if (!downloadUrl || !isAllowedArchiveUrl(downloadUrl)) throw new Error(tr("沒有有效下載網址", "No valid download URL was found"));
    return {
      url: downloadUrl,
      fileName: String(info?.file_name || info?.filename || info?.name || context.filename || ""),
      headers: resolvedDownloadHeaders(downloadUrl, context.origin, context.accessToken, context.accountId),
      strategy: candidate.label,
    };
  }

  async function resolveArchiveFileRequest(message, signal) {
    const directUrl = String(message?.url || "").trim();
    const fileId = String(message?.fileId || "").trim();
    const conversationId = String(message?.conversationId || "").trim();
    const messageId = String(message?.messageId || "").trim();
    const sandboxPaths = [message?.sandboxPath, ...(Array.isArray(message?.sandboxPaths) ? message.sandboxPaths : [])]
      .map((value) => String(value || "").trim())
      .filter((value, index, array) => value && array.indexOf(value) === index);
    const accessToken = String(message?.accessToken || "").trim();
    const accountId = String(message?.accountId || "").trim();
    const origin = trustedChatOrigin(message?.origin);
    if (!origin || message.origin !== origin) throw new Error("Untrusted archive origin");
    const context = {
      origin,
      accessToken,
      accountId,
      filename: String(message?.filename || ""),
    };

    // When the content script already resolved a signed URL from the ChatGPT page, use it
    // directly. Re-resolving the same file from the extension background was the source of
    // repeated HTTP 403 failures for ZIP, XPI, Markdown, and uploaded files.
    if (directUrl) {
      if (!isAllowedArchiveUrl(directUrl)) throw new Error(tr("這個連結不是允許封存的 ChatGPT／OpenAI 附件網址", "This URL is not an allowed ChatGPT/OpenAI attachment URL"));
      return {
        url: directUrl,
        fileName: context.filename,
        headers: resolvedDownloadHeaders(directUrl, origin, accessToken, accountId),
        strategy: "pre-resolved-url",
      };
    }

    const hasInterpreterSource = Boolean(conversationId && messageId && sandboxPaths.length);
    if (!fileId && !hasInterpreterSource) {
      throw new Error(tr("缺少附件網址、檔案識別碼或可解析的 sandbox 資訊", "Missing attachment URL, file identifier, or resolvable sandbox metadata"));
    }
    if (!conversationId) throw new Error(tr("缺少聊天室 ID，無法解析檔案下載網址", "Missing conversation ID; the file download URL cannot be resolved"));
    if (!isAllowedArchiveUrl(`${origin}/`)) throw new Error(tr("聊天室來源網域不在允許清單", "The conversation origin is not on the allowed list"));

    const failures = [];
    for (const candidate of metadataCandidates(message)) {
      try {
        return await tryMetadataCandidate(candidate, context, signal);
      } catch (error) {
        failures.push(`${candidate.label}:${error?.status || error?.message || "error"}`);
      }
    }
    throw new Error(tr("所有下載端點皆失敗（{failures}）", "All download endpoints failed ({failures})", { failures: failures.join("; ") }));
  }

  function safeDirectDownloadFilename(value, fallback = "ChatGPT-file") {
    let name = String(value || "").trim();
    try { name = decodeURIComponent(name); } catch (_) {}
    name = name.split(/[\\/]/).pop() || "";
    name = name
      .replace(/[<>:"|?*\x00-\x1f\x7f]/g, "_")
      .replace(/[. ]+$/g, "")
      .trim();
    if (!name) name = String(fallback || "ChatGPT-file").replace(/[\\/]/g, "_");
    if (name.length > 220) {
      const dot = name.lastIndexOf(".");
      const extension = dot > 0 && name.length - dot <= 20 ? name.slice(dot) : "";
      name = `${name.slice(0, Math.max(1, 220 - extension.length))}${extension}`;
    }
    return name || "ChatGPT-file";
  }

  function directDownloadHeaders(resolved) {
    const headers = resolved?.headers && typeof resolved.headers === "object" ? resolved.headers : {};
    return Object.entries(headers)
      .filter(([name, value]) => name && value !== undefined && value !== null)
      .map(([name, value]) => ({ name: String(name), value: String(value) }));
  }

  function directDownloadOptions(resolved, filename, sender) {
    const options = {
      url: resolved.url,
      filename,
      conflictAction: "uniquify",
      saveAs: false,
    };
    const headers = directDownloadHeaders(resolved);
    if (headers.length) options.headers = headers;
    if (sender?.tab?.incognito && !chromeWorker) options.incognito = true;
    // Do not pass cookieStoreId without the Firefox cookies permission. Firefox already
    // uses the normal browsing cookie store when cookieStoreId is omitted, while passing
    // even "firefox-default" explicitly causes downloads.download() to reject with
    // "No permission for cookieStoreId" for this extension.
    return options;
  }

  async function startVerifiedDownload(resolved, filename, sender, signal) {
    const options = directDownloadOptions(resolved, filename, sender);
    const sensitive = Boolean(resolved.headers?.authorization || resolved.headers?.["chatgpt-account-id"]);
    if (!sensitive) {
      // Signed CDN links need no custom identity or authorization headers.
      delete options.headers;
      return api.downloads.download(options);
    }
    if (!trustedChatOrigin(resolved.url)) throw new Error("Untrusted authenticated download origin");
    if (chromeWorker) return globalThis.CQS_CHROME_DOWNLOAD.start(resolved, filename, options);
    // The download manager does not expose redirect policy. Fetch authenticated
    // content with a strict redirect boundary, then give it a local Blob URL.
    const response = await fetch(resolved.url, {
      method: "GET", credentials: "include", redirect: "error",
      referrerPolicy: "no-referrer", cache: "no-store", headers: resolved.headers, signal,
    });
    if (!response.ok || (/text\/html/i.test(response.headers.get("content-type") || "") && !/\.html?$/i.test(filename))) throw new Error("Authenticated download did not return a file");
    const blobUrl = URL.createObjectURL(await response.blob());
    let id;
    const release = () => {
      api.downloads.onChanged?.removeListener(onChanged);
      URL.revokeObjectURL(blobUrl);
    };
    const onChanged = change => {
      if (change.id === id && ["complete", "interrupted"].includes(change.state?.current)) release();
    };
    try {
      delete options.headers;
      options.url = blobUrl;
      api.downloads.onChanged?.addListener(onChanged);
      id = await api.downloads.download(options);
      const downloads = await api.downloads.search({ id }).catch(() => []);
      if (["complete", "interrupted"].includes(downloads?.[0]?.state)) release();
      return id;
    } catch (error) { release(); throw error; }
  }

  async function startDirectDownload(message, sender) {
    if (!api.downloads?.download) {
      return { ok: false, reason: "downloads-unavailable", message: tr("Firefox 下載管理器無法使用。", "The Firefox download manager is unavailable.") };
    }
    const senderUrl = String(sender?.tab?.url || "");
    if (!/^https:\/\/(?:chatgpt\.com|chat\.openai\.com)(?:\/|$)/i.test(senderUrl)) {
      return { ok: false, reason: "invalid-sender", message: tr("直接下載只能從 ChatGPT 對話頁啟動。", "Direct download can only be started from a ChatGPT conversation page.") };
    }

    const controller = new AbortController();
    let resolved;
    try {
      message = boundArchiveMessage(message, sender);
      resolved = await resolveArchiveFileRequest(message, controller.signal);
    } catch (error) {
      return { ok: false, reason: "resolve-failed", message: error?.message || tr("無法解析檔案下載網址。", "Could not resolve the file download URL.") };
    }

    const fallbackName = String(message?.fileId || "ChatGPT-file");
    const filename = safeDirectDownloadFilename(resolved?.fileName || message?.filename, fallbackName);
    try {
      const downloadId = await startVerifiedDownload(resolved, filename, sender, controller.signal);
      return { ok: true, downloadId, filename, strategy: resolved.strategy || "" };
    } catch (firstError) {
      // A signed URL can expire between page-side resolution and Firefox accepting the
      // download. If an ID is available, resolve it once more without the stale URL.
      if (String(message?.url || "").trim() && String(message?.fileId || "").trim()) {
        try {
          const fresh = await resolveArchiveFileRequest({ ...message, url: "" }, controller.signal);
          const freshName = safeDirectDownloadFilename(fresh?.fileName || filename, fallbackName);
          const downloadId = await startVerifiedDownload(fresh, freshName, sender, controller.signal);
          return { ok: true, downloadId, filename: freshName, strategy: fresh.strategy || "file-id-refresh" };
        } catch (retryError) {
          return {
            ok: false,
            reason: "download-failed",
            message: tr("Firefox 無法開始下載：{error}", "Firefox could not start the download: {error}", { error: retryError?.message || firstError?.message || tr("未知錯誤", "Unknown error") }),
          };
        }
      }
      return {
        ok: false,
        reason: "download-failed",
        message: tr("Firefox 無法開始下載：{error}", "Firefox could not start the download: {error}", { error: firstError?.message || tr("未知錯誤", "Unknown error") }),
      };
    }
  }

  // Chrome ports serialize JSON, not structured-cloned ArrayBuffers.
  // Use bounded JSON chunks; Firefox retains its existing binary path.
  function* archiveChunkMessages(buffer, loadedBefore, jsonTransport) {
    if (!jsonTransport) {yield {type:"chunk",buffer,loaded:loadedBefore+buffer.byteLength};return;}
    const bytes=new Uint8Array(buffer);
    for(let offset=0;offset<bytes.length;offset+=65536) {
      const part=bytes.subarray(offset,offset+65536);
      yield {type:"chunk",buffer:{data:Array.from(part)},loaded:loadedBefore+offset+part.length};
    }
  }

  function registerArchiveDownloadPort() {
    if (!api.runtime.onConnect?.addListener) return;
    api.runtime.onConnect.addListener((port) => {
      if (port?.name !== "cqs-archive-download") return;
      try { boundArchiveMessage({}, port.sender); } catch (_) { port.disconnect(); return; }

      let controller = null;
      let continueResolver = null;
      let started = false;
      let disconnected = false;

      const post = (message) => {
        if (disconnected) return false;
        try {
          port.postMessage(message);
          return true;
        } catch (_) {
          return false;
        }
      };

      const waitForContinue = () => new Promise((resolve) => {
        continueResolver = resolve;
      });

      const finishWait = (allowed) => {
        const resolve = continueResolver;
        continueResolver = null;
        resolve?.(Boolean(allowed));
      };

      const abort = () => {
        try { controller?.abort(); } catch (_) {}
        finishWait(false);
      };

      async function fetchResolvedFile(resolved, signal) {
        return fetch(resolved.url, {
          method: "GET",
          credentials: trustedChatOrigin(resolved.url) ? "include" : "omit",
          redirect: "error",
          referrerPolicy: "no-referrer",
          cache: "no-store",
          headers: resolved.headers,
          signal,
        });
      }

      async function streamDownload(message) {
        controller = new AbortController();
        let response;
        let resolved;
        const attempts = [];
        try {
          resolved = await resolveArchiveFileRequest(message, controller.signal);
          attempts.push(resolved.strategy || "initial");
          response = await fetchResolvedFile(resolved, controller.signal);

          // Signed attachment URLs can expire while the user reviews the archive plan.
          // When a pre-resolved URL returns an authorization/not-found response, discard it
          // and resolve the file ID again using the current ChatGPT session before failing.
          if (
            !response.ok
            && String(message?.url || "").trim()
            && String(message?.fileId || "").trim()
            && [401, 403, 404].includes(Number(response.status))
          ) {
            attempts.push(`pre-resolved-http-${response.status}`);
            try { response.body?.cancel?.(); } catch (_) {}
            resolved = await resolveArchiveFileRequest({ ...message, url: "" }, controller.signal);
            attempts.push(resolved.strategy || "file-id-fallback");
            response = await fetchResolvedFile(resolved, controller.signal);
          }
        } catch (error) {
          if (error?.name === "AbortError") post({ type: "cancelled" });
          else post({
            type: "error",
            message: tr("下載連線失敗：{error}{attempts}", "Download connection failed: {error}{attempts}", { error: error?.message || tr("未知錯誤", "Unknown error"), attempts: attempts.length ? ` (${attempts.join(" → ")})` : "" }),
          });
          return;
        }

        if (!response.ok) {
          post({
            type: "error",
            message: tr("伺服器回傳 HTTP {status}{attempts}", "Server returned HTTP {status}{attempts}", { status: response.status, attempts: attempts.length ? ` (${attempts.join(" → ")})` : "" }),
          });
          return;
        }

        const headers = {
          contentType: String(response.headers?.get?.("content-type") || ""),
          contentLength: String(response.headers?.get?.("content-length") || ""),
          contentDisposition: String(response.headers?.get?.("content-disposition") || ""),
          finalUrl: String(response.url || resolved?.url || message?.url || ""),
          fileName: String(resolved?.fileName || message?.filename || ""),
        };
        if (!post({ type: "meta", ...headers })) return;

        const allowed = await waitForContinue();
        if (!allowed || disconnected) {
          abort();
          post({ type: "cancelled" });
          return;
        }

        let loaded = 0;
        try {
          if (response.body?.getReader) {
            const reader = response.body.getReader();
            try {
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (disconnected) throw new DOMException("Cancelled", "AbortError");
                const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
                const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
                for(const chunk of archiveChunkMessages(buffer,loaded,chromeWorker)) {
                  if(!post(chunk)) throw new DOMException("Disconnected", "AbortError");
                }
                loaded += bytes.byteLength;
              }
            } finally {
              try { await reader.cancel(); } catch (_) {}
              reader.releaseLock?.();
            }
          } else {
            const buffer = await response.arrayBuffer();
            for(const chunk of archiveChunkMessages(buffer,0,chromeWorker)) {
              if(!post(chunk)) return;
            }
            loaded = buffer.byteLength;
          }
          post({ type: "done", loaded });
        } catch (error) {
          if (error?.name === "AbortError" || disconnected) post({ type: "cancelled" });
          else post({ type: "error", message: tr("讀取檔案內容失敗：{error}", "Failed to read file content: {error}", { error: error?.message || tr("未知錯誤", "Unknown error") }) });
        } finally {
          controller = null;
        }
      }

      port.onMessage.addListener((message) => {
        if (!message || typeof message !== "object") return;
        if (message.type === "start" && !started) {
          started = true;
          try { void streamDownload(boundArchiveMessage(message, port.sender)); }
          catch (_) { post({ type: "error", message: "Invalid archive sender or origin" }); }
          return;
        }
        if (message.type === "continue") finishWait(true);
        if (message.type === "cancel") abort();
      });

      port.onDisconnect.addListener(() => {
        disconnected = true;
        abort();
      });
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

  // Old content scripts may still send this message during an upgrade.
  // Reject it at the background boundary: rollover must never create a tab.
  function openRolloverCleanTab() {
    return Promise.resolve({ok:false,reason:"same-tab-rollover-only"});
  }

  // Source remains the durable owner until the destination commits the
  // two-scope transfer. A tab-create acknowledgement is not a commit.
  const ROLLOVER_DESTINATION_GRACE_MS=90000;
  function recoverPendingRollover(message,sender) {
    return withQueueLeaseMutation(async()=>{
      const tabId=senderTabId(sender),origin=trustedChatOrigin(sender?.url||sender?.tab?.url||"");
      if(tabId<0 || !origin || origin!==trustedChatOrigin(sender?.tab?.url||"")
        || (sender.frameId!=null&&sender.frameId!==0) || !api.tabs?.get || typeof message.id!=="string") return {ok:false,reason:"invalid-context"};
      let path;
      try {path=new URL(sender.tab.url).pathname;if(new URL(sender.url||sender.tab.url).pathname!==path)return {ok:false,reason:"invalid-context"};} catch (_) {return {ok:false,reason:"invalid-context"};}
      const route=/^\/g\/(g-p-[A-Za-z0-9_-]+)(?:\/[^/]+)?\/c\/([A-Za-z0-9_-]{8,})\/?$/.exec(path);
      const standalone=/^\/c\/([A-Za-z0-9_-]{8,})\/?$/.exec(path);
      if(!route&&!standalone) return {ok:false,reason:"source-project-unverified"};
      const scope="conversation:"+(route?route[2]:standalone[1]),key="cqs_queue_sender_state_v5:"+encodeURIComponent(scope);
      const source=await storageGet(key);
      if(source?.rolloverTransfer?.id===message.id && !source.rolloverId) return {ok:true,status:"committed"};
      if(!source || source.scopeKey!==scope || source.rolloverId!==message.id || source.pausedReason!=="error"
        || !source.queue?.length || (standalone&&source.standaloneRolloverConfirmed!==true)) return {ok:false,reason:"source-plan-invalid"};
      const prefix="cqs_rollover_tab_v1:",localKey=prefix+tabId;
      // Journal moves and queue lease acquisition use the same background
      // mutation chain. Never steal a journal while either scope is leased.
      const all=await queueLeaseStorage.get(null);
      const matches=Object.entries(all||{}).filter(([k,v])=>k.startsWith(prefix)&&v?.id===message.id&&v.scope===scope);
      if(matches.length>1) return {ok:false,reason:"transfer-journal-conflict"};
      if(!matches.length) {
        // A crash can occur after persisting rolloverId but before writing
        // the journal. Rebuild only from the authoritative source failure
        // and exact route, with no live scope lock or competing journal.
        if(all[localKey]?.id || (source.rolloverTransfer?.id && !source.queue.some(item=>!archivedRolloverAttempt(source,item)))) return {ok:false,reason:"transfer-journal-missing"};
        const {leases}=await readQueueLeaseState();
        if(leases[scope]||leases["draft-tab:"+tabId]) return {ok:true,status:"pending"};
        const timeout=source.failureCode==="response-timeout-rollover"?timeoutRolloverReceipt(source,scope,path):null;
        const length=source.failureCode==="conversation-length-limit"&&String(source.newConversationMessage||"").trim();
        if(!timeout&&!length) return {ok:false,reason:"transfer-journal-missing"};
        const execution=!timeout&&source.queue.some(row=>row.kind==="rollover")?interruptedExecutionReceipt(source):null;
        const lengthRecovery=length&&source.rolloverLengthRecovery?.transactionId===message.id?source.rolloverLengthRecovery.proof:null;
        const journal={id:message.id,scope,sourcePath:path,project:route?route[1]:"standalone",createdAt:Date.now(),
          navigationIntent:true,cleanProjectRoute:true,...(standalone?{standaloneConfirmed:true}:{}),
          ...(timeout?{timeoutRecovery:timeout}:{}),...(lengthRecovery?{lengthRecovery}:{}),...(execution?{interruptedExecution:execution}:{})};
        if(!rolloverSourceHandoffAllowed(source,journal)) return {ok:false,reason:"source-plan-invalid"};
        await queueLeaseStorage.set({[localKey]:journal});
        return {ok:true,status:"reclaimed",journal};
      }
      const [ownerKey,journal]=matches[0],owner=Number(ownerKey.slice(prefix.length));
      if(!Number.isInteger(owner)||owner<0||journal.sourcePath!==path||journal.navigationIntent!==true
        || journal.project!==(route?route[1]:"standalone")||!Number.isFinite(journal.createdAt)
        || (standalone&&journal.standaloneConfirmed!==true)||!rolloverSourceHandoffAllowed(source,journal)
        || (journal.binding&&(journal.binding.raw!==source.newConversationMessage||journal.binding.scope!==scope||journal.binding.autoStopEnabled!==(source.autoStopEnabled===true)))) return {ok:false,reason:"source-plan-invalid"};
      if(ownerKey===localKey) return {ok:true,status:"reclaimed",journal};
      if(all[localKey]?.id) return {ok:false,reason:"transfer-already-pending"};
      if(Date.now()-journal.createdAt<ROLLOVER_DESTINATION_GRACE_MS) return {ok:true,status:"pending",tabId:owner};
      const {leases}=await readQueueLeaseState();
      if(leases[scope]||leases["draft-tab:"+owner]||leases["draft-tab:"+tabId]) return {ok:true,status:"pending",tabId:owner};
      // Re-read the source/journal after asynchronous lock inspection.
      // A destination that already committed is never replayed.
      const current=await storageGet(key),currentJournal=await storageGet(ownerKey);
      if(current?.rolloverTransfer?.id===message.id&&!current.rolloverId) return {ok:true,status:"committed"};
      if(current?.rolloverId!==message.id||currentJournal?.id!==message.id||currentJournal.scope!==scope
        || current.pausedReason!=="error"||!rolloverSourceHandoffAllowed(current,currentJournal)) return {ok:false,reason:"source-plan-invalid"};
      // The old destination can have a user draft or be navigated away.
      // Do not close, reload, or overwrite it. Revoke only its uncommitted
      // journal; its next lease-protected validation will reject the old ID.
      const reclaimed={...currentJournal,createdAt:Date.now(),fallbackAt:0,cleanProjectRoute:true,cleanTabAttempted:false};
      await queueLeaseStorage.set({[localKey]:reclaimed,[ownerKey]:null});
      return {ok:true,status:"reclaimed",journal:reclaimed};
    });
  }

  // Preserve a conflicting draft under a separate non-executable key.
  // Only an authorized source transaction may isolate its own tab's draft.
  function archiveOccupiedRolloverDraft(message,sender) {
    return withQueueLeaseMutation(async()=>withScheduleMutation(async()=>{
      const tabId=senderTabId(sender),url=sender?.tab?.url||"",origin=trustedChatOrigin(url);
      if(tabId<0||!origin||(sender.frameId!=null&&sender.frameId!==0)||!message?.id) return {ok:false,reason:"invalid-context"};
      let path;
      try {path=new URL(url).pathname;if(sender.url&&(trustedChatOrigin(sender.url)!==origin||new URL(sender.url).pathname!==path))return {ok:false,reason:"invalid-context"};}
      catch(_) {return {ok:false,reason:"invalid-context"};}
      const route=path.match(/^(?:\/g\/(g-p-[A-Za-z0-9_-]+)(?:\/[^/]+)?)?\/c\/([A-Za-z0-9_-]{8,})\/?$/);
      if(!route) return {ok:false,reason:"source-project-unverified"};
      const scope="conversation:"+route[2],draftScope="draft-tab:"+tabId;
      const key=s=>"cqs_queue_sender_state_v5:"+encodeURIComponent(s);
      const journalKey="cqs_rollover_tab_v1:"+tabId;
      const data=await queueLeaseStorage.get([key(scope),key(draftScope),journalKey,SCHEDULE_STORAGE_KEY]);
      const source=data?.[key(scope)],draft=data?.[key(draftScope)],journal=data?.[journalKey],schedule=data?.[SCHEDULE_STORAGE_KEY];
      if(!source||source.scopeKey!==scope||source.rolloverId!==message.id||source.pausedReason!=="error"
        ||!source.queue?.length||journal?.id!==message.id||journal.scope!==scope||journal.sourcePath!==path
        ||journal.project!==(route[1]||"standalone")||journal.navigationIntent!==true
        ||(!route[1]&&(source.standaloneRolloverConfirmed!==true||journal.standaloneConfirmed!==true))
        ||!rolloverSourceHandoffAllowed(source,journal)
        ||(journal.binding&&(journal.binding.scope!==scope||journal.binding.raw!==source.newConversationMessage||journal.binding.autoStopEnabled!==(source.autoStopEnabled===true))))
        return {ok:false,reason:"source-plan-invalid"};
      const {leases}=await readQueueLeaseState();
      if(leases[scope]||leases[draftScope]) return {ok:false,reason:"transfer-lock-unavailable"};
      const items=Array.isArray(schedule?.items)?schedule.items:[];
      const orphaned=items.filter(item=>item?.scopeKey===draftScope);
      if(orphaned.some(item=>item.status==="firing")) return {ok:false,reason:"draft-schedule-firing"};
      if(draft==null&&!orphaned.length) return {ok:true};
      const archiveKey="cqs_orphaned_tab_queue_v1:"+tabId+":"+makeToken();
      const writes={[archiveKey]:{tabId,archivedAt:Date.now(),reason:"occupied-rollover-draft",draft:draft??null,scheduledItems:orphaned},[key(draftScope)]:null};
      if(orphaned.length) writes[SCHEDULE_STORAGE_KEY]={...schedule,updatedAt:Date.now(),items:items.filter(item=>item?.scopeKey!==draftScope)};
      await queueLeaseStorage.set(writes);
      for(const item of orphaned) {try {await api.alarms?.clear?.(scheduleAlarmName(item.id));}catch(_) {}}
      return {ok:true,archived:true};
    }));
  }

  function queueLeaseReply(task) {
    return Promise.resolve(task).catch(() => ({ok:false,reason:"lease-storage-unavailable",retryAfterMs:3000}));
  }

  function handleRuntimeMessage(message, sender) {
    if (!message || typeof message !== "object") return undefined;
    if (message.type === "CQS_GET_TAB_CONTEXT") {
      return getQueueTabContext(sender);
    }
    if (message.type === "CQS_CLAIM_LEGACY_QUEUE") {
      return claimLegacyQueue(message, sender);
    }
    if (message.type === "CQS_ROLLOVER_CLEAN_TAB") {
      return queueLeaseReply(openRolloverCleanTab(message,sender));
    }
    if (message.type === "CQS_ROLLOVER_ARCHIVE_DRAFT") {
      return queueLeaseReply(archiveOccupiedRolloverDraft(message,sender));
    }
    if (message.type === "CQS_ROLLOVER_RECOVER_PENDING") {
      return queueLeaseReply(recoverPendingRollover(message,sender));
    }
    if (message.type === "CQS_QUEUE_LEASE_ACQUIRE") {
      return queueLeaseReply(acquireQueueLease(message, sender));
    }
    if (message.type === "CQS_QUEUE_LEASE_RENEW") {
      return queueLeaseReply(renewQueueLease(message, sender));
    }
    if (message.type === "CQS_QUEUE_LEASE_RELEASE") {
      return queueLeaseReply(releaseQueueLease(message, sender));
    }
    if (message.type === "CQS_QUEUE_LEASE_TRANSFER") {
      return queueLeaseReply(transferQueueLease(message, sender));
    }
    if (message.type === "CQS_QUEUE_LEASE_SAVE") {
      return queueLeaseReply(saveQueueUnderLease(message, sender));
    }
    if (message.type === "CQS_SCHEDULE_CREATE") {
      return scheduleStartup.then(()=>createScheduledMessage(message, sender));
    }
    if (message.type === "CQS_SCHEDULE_LIST") {
      return scheduleStartup.then(()=>listScheduledMessages(message, sender));
    }
    if (message.type === "CQS_SCHEDULE_CANCEL") {
      return scheduleStartup.then(()=>cancelScheduledMessage(message, sender));
    }
    if (message.type === "CQS_SCHEDULE_SCOPE_TRANSFER") {
      return scheduleStartup.then(()=>transferScheduledScope(message, sender));
    }
    if (message.type === "CQS_RESPONSE_COMPLETE") {
      return createCompletionNotification(message, sender);
    }
    if (message.type === "CQS_DIRECT_DOWNLOAD") {
      return startDirectDownload(message, sender);
    }
    if (message.type === "CQS_TEST_NOTIFICATION") {
      return createTestNotification();
    }
    return undefined;
  }

  api.runtime.onMessage.addListener((message,sender,sendResponse) => {
    const task=handleRuntimeMessage(message,sender);
    if(task===undefined || !chromeWorker) return task;
    Promise.resolve(task).then(sendResponse,()=>sendResponse({ok:false,reason:"background-operation-failed"}));
    return true;
  });

  let clickListenerRegistered = false;
  function registerNotificationClickListener() {
    if (clickListenerRegistered || !api.notifications?.onClicked?.addListener) return;
    api.notifications.onClicked.addListener(async (id) => {
      const value = String(id);
      const responseMatch = /^cqs-response-(-?\d+)-/.exec(value);
      const scheduleMatch = /^cqs-schedule-(?:start|success|failed)-(-?\d+)-/.exec(value);
      const tabId = Number(responseMatch?.[1] ?? scheduleMatch?.[1] ?? -1);
      try {
        if (tabId >= 0) {
          const tab = await api.tabs.get(tabId);
          await api.tabs.update(tabId, { active: true });
          if (Number.isInteger(tab.windowId)) {
            await api.windows.update(tab.windowId, { focused: true });
          }
        }
      } catch (_) {}
      try {
        await api.notifications.clear(id);
      } catch (_) {}
    });
    clickListenerRegistered = true;
  }

  try {
    api.tabs?.onCreated?.addListener(tab=>{void beginNewTabIsolation(tab?.id);});
    api.tabs?.onRemoved?.addListener((tabId) => {
      newTabIsolationTasks.delete(tabId);
      releaseQueueLeasesForTab(tabId).catch(() => undefined);
      // Diagnostics are per-tab, not an unbounded browser history.
      const keys=[QUEUE_PROBE_KEY+tabId,"cqs_queue_focus_trace_v1:"+tabId,"cqs_queue_unfocused_entry_v1:"+tabId,"cqs_queue_unfocused_failure_v1:"+tabId];
      queueProbeWrites=queueProbeWrites.catch(()=>{}).then(()=>api.storage?.local?.remove?.(keys)).catch(()=>{});
    });
  } catch (_) {}

  // Prune expired leases whenever the non-persistent MV3 background script starts.
  withQueueLeaseMutation(async () => {
    const { leases, changed } = await readQueueLeaseState();
    if (changed) await writeQueueLeaseState(leases);
  }).catch(() => undefined);

  try {
    api.alarms?.onAlarm?.addListener((alarm) => {
      const name = String(alarm?.name || "");
      if(name===QUEUE_WAKE_ALARM) {void wakeQueueTabs(Number(alarm.scheduledTime)||0);return;}
      if (!name.startsWith(SCHEDULE_ALARM_PREFIX)) return;
      const id = name.slice(SCHEDULE_ALARM_PREFIX.length);
      if (id) void scheduleStartup.then(()=>fireScheduledItem(id));
    });
  } catch (_) {}

  // Gate incoming schedule actions on startup reconciliation.
  const scheduleStartup=syncScheduledAlarms().catch((error) => console.error("[CQS] scheduled alarm sync failed", error));

  void ensureQueueWakeAlarm();
  registerNotificationClickListener();
  registerArchiveDownloadPort();
  api.permissions?.onAdded?.addListener(registerNotificationClickListener);
})();
