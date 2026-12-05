(() => {
  const api = globalThis.browser || globalThis.chrome;
  const tr = globalThis.CQS_I18N?.t || ((zhTW, _en, values = {}) => String(zhTW ?? "").replace(/\{([A-Za-z0-9_]+)\}/g, (match, key) => values?.[key] ?? match));
  globalThis.CQS_I18N?.localizeDocument?.(document);
  try { document.title = api?.i18n?.getMessage?.("extensionName") || "ChatGPT Queue Sender"; } catch (_) {}
  const SETTINGS_KEY = "cqs_notification_settings_v1";
  const QUEUE_SETTINGS = globalThis.CQS_QUEUE_SETTINGS;
  document.getElementById("version").textContent = "v" + api.runtime.getManifest().version;
  const DEFAULT_SETTINGS = Object.freeze({
    enabled: false,
    desktop: true,
    sound: true,
    onlyWhenHidden: true,
  });

  const elements = {
    enabled: document.getElementById("enabled"),
    desktop: document.getElementById("desktop"),
    sound: document.getElementById("sound"),
    onlyWhenHidden: document.getElementById("onlyWhenHidden"),
    subsettings: document.getElementById("subsettings"),
    testButton: document.getElementById("testButton"),
    status: document.getElementById("status"),
    maxQueue: document.getElementById("maxQueue"),
    queueLimitForm: document.getElementById("queueLimitForm"),
    saveQueueLimit: document.getElementById("saveQueueLimit"),
  };

  let settings = { ...DEFAULT_SETTINGS };
  let audioContext = null;
  let savedQueueLimit = null;
  let queueLimitLoaded = false;
  let queueLimitRevision = 0;
  let pendingLimit = null;
  let dirtyLimit = false;

  function setStatus(message, kind = "") {
    elements.status.textContent = message;
    elements.status.dataset.kind = kind;
  }

  function render() {
    elements.enabled.checked = settings.enabled;
    elements.desktop.checked = settings.desktop;
    elements.sound.checked = settings.sound;
    elements.onlyWhenHidden.checked = settings.onlyWhenHidden;
    elements.subsettings.setAttribute("aria-disabled", settings.enabled ? "false" : "true");
    for (const input of [elements.desktop, elements.sound, elements.onlyWhenHidden]) {
      input.disabled = !settings.enabled;
    }
    elements.testButton.disabled = !settings.enabled || (!settings.desktop && !settings.sound);
  }

  async function loadSettings() {
    try {
      const result = await api.storage.local.get(SETTINGS_KEY);
      settings = {
        ...DEFAULT_SETTINGS,
        ...(result?.[SETTINGS_KEY] || {}),
      };
    } catch (_) {
      settings = { ...DEFAULT_SETTINGS };
    }
    render();
  }

  async function loadQueueLimit() {
    const revision=++queueLimitRevision;
    const input=elements.maxQueue;
    input.min=String(QUEUE_SETTINGS.minLimit);
    input.max=String(QUEUE_SETTINGS.maxLimit);
    try {
      const result=await QUEUE_SETTINGS.getStoredValues(api);
      if (revision!==queueLimitRevision) return;
      const resolved=QUEUE_SETTINGS.readLimit(result,savedQueueLimit);
      if (!QUEUE_SETTINGS.isValidLimit(resolved.limit) || resolved.source==="memory") throw new Error("Queue configuration missing or invalid");
      savedQueueLimit=resolved.limit;
      if (!dirtyLimit) input.value=String(savedQueueLimit);
      queueLimitLoaded=true;
      input.disabled=false;
      elements.saveQueueLimit.disabled=false;
    } catch (_) {
      if (revision!==queueLimitRevision) return;
      // Never display the default as if it had been successfully read.
      if (!queueLimitLoaded) input.value="";
      setStatus(tr("無法讀取佇列上限。", "Could not load the saved queue limit. Reopen the popup to retry."),"error");
    }
  }

  async function persistQueueLimit(limit, force=false) {
    if (!queueLimitLoaded || !QUEUE_SETTINGS.isValidLimit(limit)) return;
    if (!force && (pendingLimit===limit || (pendingLimit===null && savedQueueLimit===limit))) return;
    const revision=++queueLimitRevision;
    pendingLimit=limit;
    try {
      // Start the actual storage request during the user's input event.
      // No debounce timer or later navigation is required to save it.
      await api.storage.local.set(QUEUE_SETTINGS.limitWrite(limit));
      const result=await QUEUE_SETTINGS.getStoredValues(api);
      if (revision!==queueLimitRevision) return;
      if (QUEUE_SETTINGS.readLimit(result).limit!==limit || result?.[QUEUE_SETTINGS.key]!==limit
        || result?.[QUEUE_SETTINGS.recordKey]?.limit!==limit) throw new Error("Queue limit write verification failed");
      savedQueueLimit=limit;
      dirtyLimit=false;
      setStatus(tr("每個聊天室的佇列上限已設為 {max}。", "Queue limit saved: {max} messages per conversation.", {max:limit}),"ok");
    } catch (_) {
      if (revision!==queueLimitRevision) return;
      setStatus(tr("無法儲存佇列上限。", "Could not save the queue limit. Press Save to retry."),"error");
    } finally {
      if (revision===queueLimitRevision) pendingLimit=null;
    }
  }

  elements.maxQueue.addEventListener("input",()=>{
    dirtyLimit=true;
    const limit=elements.maxQueue.valueAsNumber;
    if (QUEUE_SETTINGS.isValidLimit(limit)) void persistQueueLimit(limit);
    else setStatus(tr("請輸入 1 至 500。","Enter a whole number from 1 to 500."),"error");
  });
  elements.queueLimitForm.addEventListener("submit",event=>{
    event.preventDefault();
    const limit=elements.maxQueue.valueAsNumber;
    if (!QUEUE_SETTINGS.isValidLimit(limit)) {elements.maxQueue.reportValidity();return;}
    void persistQueueLimit(limit,true);
  });
  api.storage.onChanged?.addListener((changes,area)=>{
    if (area==="local" && QUEUE_SETTINGS.keys.some(key=>Object.prototype.hasOwnProperty.call(changes,key))
      && pendingLimit===null && !dirtyLimit) void loadQueueLimit();
  });

  async function saveSettings() {
    await api.storage.local.set({ [SETTINGS_KEY]: settings });
    render();
  }

  async function ensureNotificationPermission() {
    try {
      return await api.permissions.contains({ permissions: ["notifications"] });
    } catch (_) {
      return false;
    }
  }

  async function playTestChime() {
    const AudioContextCtor = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContextCtor) return false;
    try {
      audioContext ||= new AudioContextCtor();
      if (audioContext.state === "suspended") await audioContext.resume();
      const now = audioContext.currentTime;
      const gain = audioContext.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.10, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
      gain.connect(audioContext.destination);

      for (const [frequency, offset, duration] of [[659.25, 0, 0.32], [880, 0.18, 0.42]]) {
        const oscillator = audioContext.createOscillator();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, now + offset);
        oscillator.connect(gain);
        oscillator.start(now + offset);
        oscillator.stop(now + offset + duration);
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  elements.enabled.addEventListener("change", async () => {
    settings.enabled = elements.enabled.checked;
    if (settings.enabled && settings.desktop) {
      const granted = await ensureNotificationPermission();
      if (!granted) {
        settings.desktop = false;
        setStatus(tr("未取得通知權限，仍可只使用提示音。", "Notification permission was not granted. You can still use the sound alert."), "error");
      } else {
        setStatus(tr("完成提醒已開啟。", "Completion alerts are enabled."), "ok");
      }
    } else {
      setStatus(settings.enabled ? tr("完成提醒已開啟。", "Completion alerts are enabled.") : tr("完成提醒已關閉。", "Completion alerts are disabled."), settings.enabled ? "ok" : "");
    }
    await saveSettings();
  });

  elements.desktop.addEventListener("change", async () => {
    if (elements.desktop.checked) {
      const granted = await ensureNotificationPermission();
      settings.desktop = granted;
      if (!granted) setStatus(tr("Firefox 未允許系統通知。", "Firefox did not allow system notifications."), "error");
      else setStatus(tr("系統通知已開啟。", "System notifications are enabled."), "ok");
    } else {
      settings.desktop = false;
      setStatus(tr("系統通知已關閉。", "System notifications are disabled."), "");
    }
    await saveSettings();
  });

  elements.sound.addEventListener("change", async () => {
    settings.sound = elements.sound.checked;
    await saveSettings();
    setStatus(settings.sound ? tr("提示音已開啟。", "Notification sound is enabled.") : tr("提示音已關閉。", "Notification sound is disabled."), settings.sound ? "ok" : "");
  });

  elements.onlyWhenHidden.addEventListener("change", async () => {
    settings.onlyWhenHidden = elements.onlyWhenHidden.checked;
    await saveSettings();
    setStatus(settings.onlyWhenHidden ? tr("只會在離開 ChatGPT 分頁時提醒。", "Alerts will appear only when the ChatGPT tab is inactive.") : tr("即使正在觀看分頁也會提醒。", "Alerts will also appear while you are viewing the tab."), "ok");
  });

  document.getElementById("diagnosticsButton").addEventListener("click", async () => {
    try {
      const key = "cqs_queue_diagnostics_v1";
      const result = await api.storage.local.get(key);
      if (!result?.[key]) { setStatus(tr("沒有診斷報告。", "No saved diagnostic report. Reload ChatGPT and reproduce the issue."), "error"); return; }
      const url = URL.createObjectURL(new Blob([JSON.stringify(result[key], null, 2)], {type:"application/json"}));
      const link = document.createElement("a");
      link.href = url;
      link.download = "cqs-diagnostic-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setStatus(tr("診斷報告已匯出。", "Diagnostic report exported."), "ok");
    } catch (_) { setStatus(tr("無法匯出診斷。", "Could not export diagnostics."), "error"); }
  });

  elements.testButton.addEventListener("click", async () => {
    elements.testButton.disabled = true;
    let soundOk = false;
    let desktopOk = false;

    if (settings.sound) soundOk = await playTestChime();
    if (settings.desktop) {
      const granted = await ensureNotificationPermission();
      if (granted) {
        try {
          const response = await api.runtime.sendMessage({ type: "CQS_TEST_NOTIFICATION" });
          desktopOk = Boolean(response?.shown);
        } catch (_) {}
      }
    }

    if ((settings.sound && !soundOk) || (settings.desktop && !desktopOk)) {
      setStatus(tr("部分提醒未能顯示，請檢查 Firefox 或系統通知設定。", "Some alerts could not be shown. Check Firefox and system notification settings."), "error");
    } else {
      setStatus(tr("測試提醒已送出。", "Test alerts were sent."), "ok");
    }
    render();
  });

  loadSettings();
  loadQueueLimit();
})();
