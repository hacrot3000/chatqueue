/* Run: node tests/security-smoke.cjs. Source-level fixtures, no real requests. */
async function runChecks(read, URLCtor = URL) {
  const results = [];
  const check = (name, value) => { if (!value) throw new Error(name); results.push(name); };
  const load = p => read(p).replace(/\r\n/g, "\n");
  const js = ["background.js","content.js","export/conversation-api.js","export/recent-files.js","export/direct-download.js","export/archive-export.js","export/conversation-export.js","export/handoff-prompt.js","export/custom-prompts.js","export/markdown-converter.js","export/zip-writer.js","i18n.js","queue-settings.js","popup/popup.js"];
  for (const path of js) { new Function(load(path)); check("syntax " + path, true); }
  const bg = load("background.js"), content = load("content.js"), capi = load("export/conversation-api.js");
  function extract(source, first, next) {
    const a = source.indexOf(first), b = source.indexOf(next, a + first.length);
    if (a < 0 || b < 0) throw new Error("fixture anchor missing: " + first);
    return source.slice(a,b);
  }
  const auth = new Function("ARCHIVE_DEVICE_ID","URL",extract(bg, "  function isAllowedArchiveUrl(", "  function metadataCandidates(") + ";return {isAllowedArchiveUrl,trustedChatOrigin,boundArchiveMessage,resolvedDownloadHeaders};")("fixture-device",URLCtor);
  check("reject foreign and lookalike download domains", !auth.isAllowedArchiveUrl("https://chatgpt.com.evil.example/file") && !auth.isAllowedArchiveUrl("https://evil.example/file"));
  check("reject non-HTTPS and embedded URL credentials", !auth.isAllowedArchiveUrl("http://chatgpt.com/a") && !auth.isAllowedArchiveUrl("https://user:pass@chatgpt.com/a") && !auth.isAllowedArchiveUrl("https://chatgpt.com:444/a"));
  check("allow expected signed CDN host", auth.isAllowedArchiveUrl("https://files.oaiusercontent.com/a"));
  check("bearer limited to confirmed ChatGPT origin", auth.resolvedDownloadHeaders("https://chatgpt.com/a","https://chatgpt.com","fixture-token","fixture-account").authorization === "Bearer fixture-token");
  check("no bearer or account ID on signed CDN", !auth.resolvedDownloadHeaders("https://files.oaiusercontent.com/a","https://chatgpt.com","fixture-token","fixture-account").authorization && !auth.resolvedDownloadHeaders("https://files.oaiusercontent.com/a","https://chatgpt.com","fixture-token","fixture-account")["chatgpt-account-id"]);
  const sender = {url:"https://chatgpt.com/c/fixture",tab:{url:"https://chatgpt.com/c/fixture"},frameId:0};
  check("bind archive origin to sender", auth.boundArchiveMessage({},sender).origin === "https://chatgpt.com");
  let rejected = 0;
  for (const [message, source] of [[{origin:"https://openai.com"},sender],[{}, {...sender,frameId:2}],[{}, {url:"https://evil.example",tab:{url:"https://evil.example"},frameId:0}]]) {
    try {auth.boundArchiveMessage(message,source);} catch (_) {rejected++;}
  }
  check("reject origin mismatch, subframe and unrelated sender", rejected === 3);
  let calls = [];
  const client = new Function("location","fetch","URL",extract(capi,"  async function fetchJson(","  async function getSession(")+";return fetchJson;")({origin:"https://chatgpt.com"},async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({ok:true})};},URLCtor);
  await client("https://chatgpt.com/api/auth/session");
  check("session fetch rejects redirects", calls.length === 1 && calls[0].options.redirect === "error" && calls[0].options.referrerPolicy === "no-referrer");
  let foreign = false; try {await client("https://evil.example/");} catch (_) {foreign=true;}
  check("foreign API blocked before fetch", foreign && calls.length === 1);
  check("no page-owned fetch fallback", !/wrappedJSObject|cloneInto\(/.test(capi));
  const recent = load("export/recent-files.js");
  check("recent-file automatic resolver does not read session", !/getDownloadContext|collectAttachments|buildDownloadReference\(/.test(extract(recent,"  async function resolveEntry(","  function collectLatestButtons(")));
  check("no queue website storage fallback", !/\blocalStorage\s*\./.test(content));
  check("no prompt-bearing DOM completion event", !content.includes("cqs:queue-item-completed"));
  check("archive uses isolated call, not DOM listener", !load("export/archive-export.js").includes('addEventListener("cqs:open-archive-export"'));
  const storage = extract(content,"  async function storageReadKey(","  async function storageGet(");
  let failures=0;
  const isolated = new Function("firefoxApi","chromeApi","storageFailure",storage+";return {storageReadKey,storageWriteKey,storageRemoveKey};")({storage:{local:{get:async()=>{throw Error("fixture");},set:async()=>{throw Error("fixture");},remove:async()=>{throw Error("fixture");}}}},null,()=>failures++);
  check("storage failures stop without fallback", await isolated.storageReadKey("queue") === null && await isolated.storageWriteKey("queue",{}) === false && await isolated.storageRemoveKey("queue") === false && failures === 3);
  const state = {};
  const restore = new Function("state","uid","safeFailureCode",extract(content,"  function applySavedQueueState(","  async function migrateDraftScopeToConversation(")+";return applySavedQueueState;")(state,()=>"fixture",v=>v||"");
  restore({queue:[{text:"fixture",status:"sending"}]});
  check("interrupted submission is uncertain and paused",state.queue[0].status==="uncertain"&&state.pausedReason==="error");
  restore({queue:[{text:"fixture",status:"awaiting-response",submission:{userCountBefore:1}}]});
  check("confirmed awaiting-response stays recoverable",state.queue[0].status==="awaiting-response"&&state.queue[0].submission.userCountBefore===1);
  const settingsGlobal = {};
  new Function("globalThis", load("queue-settings.js"))(settingsGlobal);
  const limits = settingsGlobal.CQS_QUEUE_SETTINGS;
  check("queue limit defaults to 10 and rejects invalid values", limits.defaultLimit === 10 && [0,-1,501,1.5,"20",NaN,null,undefined].every(v=>!limits.isValidLimit(v)&&limits.normalizeLimit(v)===10));
  check("queue limit accepts 1 through 500", [1,10,50,100,500].every(v=>limits.isValidLimit(v)&&limits.normalizeLimit(v)===v));
  state.maxQueue = 5;
  restore({queue:Array.from({length:35},(_,i)=>({id:String(i),text:"message "+i,status:"pending"}))});
  check("lowering limit never truncates restored queue",state.queue.length===35&&state.queue[34].text==="message 34");
  let counter=0;
  const add = new Function("state","tr","uid","showToast","renderUi","syncRunTotal","storageSet","markManagerDirty",extract(content,"  function addMessages(","  function undoLastAdd(")+";return addMessages;")(state,(_zh,en,values={})=>en.replace("{max}",String(values.max)).replace("{room}",String(values.room)),()=>String(++counter),()=>{},()=>{},()=>{},()=>{},()=>{});
  check("over-limit existing queue rejects new entry without deleting old",add(["extra"]).length===0&&state.queue.length===35);
  state.maxQueue=36;
  check("increasing limit allows new messages immediately",add(["extra"]).length===1&&state.queue.length===36);
  check("configured limit reflected in error and enforced",add(["full"]).length===0&&state.lastError.includes("36"));
  check("queue setting stored separately and live changes observed",content.includes("changes?.[QUEUE_SETTINGS.key]")&&content.includes("maxQueue: state.maxQueue")&&load("popup/popup.js").includes("api.storage.local.set({ [QUEUE_SETTINGS.key]: limit })"));
  check("queue input independent of notification settings",load("popup/popup.html").indexOf('id="queueLimitForm"') > load("popup/popup.html").indexOf('id="onlyWhenHidden"')&&load("popup/popup.js").includes("elements.queueLimitForm.addEventListener"));
  const stale = { removed:false, remove(){this.removed=true;} };
  const owned = new WeakSet();
  const mockDoc = {getElementById:()=>stale};
  check("old extension DOM is not reused after reload", limits.getOwnedElement(mockDoc,"cqs-manager",owned)===null && stale.removed);
  stale.removed=false; owned.add(stale);
  check("current DOM and listeners preserved",limits.getOwnedElement(mockDoc,"cqs-manager",owned)===stale&&!stale.removed);
  const classify = new Function(extract(content,"  function safeFailureCode(","  function getConversationWaitReason(")+";return classifyQueueError;")();
  check("dead context diagnostic is printable and redacted",classify(new Error("can't access dead object"),"")==="extension-context-invalid");
  check("completion timeout retains concrete blocker",classify(new Error("ChatGPT response completion could not be confirmed"),"conversation-turns-not-detected")==="conversation-turns-not-detected");
  check("arbitrary errors do not expose private text",classify(new Error("secret arbitrary prompt"),"secret arbitrary prompt")==="queue-error");
  const paused={pausedReason:"error",queue:[{text:"fixture"}]};
  let timers=0;
  const arm=new Function("state","renderUi","setTimeout",extract(content,"  function requestAutoRun(","  function queueScopeReadyForInput(")+";return requestAutoRun;")(paused,()=>{},()=>timers++);
  arm();
  check("paused queue does not silently restart",timers===0&&paused.pausedReason==="error");
  check("popup can export diagnostics without page UI",load("popup/popup.js").includes("diagnosticsButton")&&load("popup/popup.js").includes("cqs_queue_diagnostics_v1"));
  const turnSource=extract(content,"  const EXTRA_TURN_SELECTORS", "  function getLatestUserTurn(");
  const element=(attrs)=>({getAttribute:n=>attrs[n]||null,hasAttribute:n=>Object.hasOwn(attrs,n),closest:()=>null});
  const doc={querySelectorAll:()=>[element({"data-message-role":"user"}),element({"data-author-role":"assistant"}),element({"data-message-role":"system"})]};
  const turns=new Function("document","isCqsUi","isVisible",turnSource+";return getConversationTurns;")(doc,()=>false,()=>true)();
  check("explicit new role attributes recognized without class guessing",turns.length===2&&turns[0].role==="user"&&turns[1].role==="assistant");
  const manifest=JSON.parse(load("manifest.json"));
  check("no cookie or webRequest permission",!manifest.permissions.includes("cookies")&&!manifest.permissions.includes("webRequest"));
  return results;
}
if (typeof module !== "undefined") {
  module.exports = { runChecks };
  if (require.main === module) {
    const fs = require("node:fs"), path = require("node:path");
    runChecks(p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8")).then(results=>{
      for(const result of results) console.log("PASS",result);
      console.log(results.length+" checks passed");
    }).catch(error=>{console.error(error);process.exitCode=1;});
  }
}
