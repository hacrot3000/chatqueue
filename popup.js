"use strict";
const API = globalThis.browser ?? globalThis.chrome,
  $ = (id) => document.getElementById(id),
  localValue = (ms) =>
    new Date(ms - new Date(ms).getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
let tab, state, current, noticeTimer, closeTimer, files=[], fileDraftKey='', draftKey='';
const call = async (m) => {
  const response = await API.runtime.sendMessage(m);
  if(response===undefined)throw new Error('The extension did not respond. Reload the add-on and try again.');
  return response;
};
const detachedTabId=Number(new URLSearchParams(location.search).get('targetTabId'))||0;
function saveDraft(){if(draftKey)localStorage.setItem(draftKey,JSON.stringify({message:$('message').value,at:$('at').value,label:$('label').value,lock:$('lock').checked}))}
function restoreDraft(){const key=`cq-popup-draft:${tab?.id||'unknown'}`;if(key===draftKey)return;draftKey=key;
  try{const d=JSON.parse(localStorage.getItem(key)||'null');if(d){if(typeof d.message==='string')$('message').value=d.message;if(typeof d.at==='string'&&d.at)$('at').value=d.at;if(typeof d.label==='string')$('label').value=d.label;$('lock').checked=!!d.lock}}catch{}
  updateCountdown();
}
function updateCountdown(){const ms=new Date($('at').value).getTime()-Date.now(),el=$('countdown');
  if(!Number.isFinite(ms)){el.textContent='Choose a date and time';return}
  if(ms<=0){el.textContent='Selected time has passed';return}
  const s=Math.ceil(ms/1000),days=Math.floor(s/86400),hours=Math.floor(s%86400/3600),minutes=Math.floor(s%3600/60),seconds=s%60;
  el.textContent=days?`Time remaining: ${days}d ${hours}h ${minutes}m ${seconds}s`:
    `Time remaining: ${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`;
}
function cancelAutoClose(){if(closeTimer){clearTimeout(closeTimer);closeTimer=0;notice('Window will stay open.')}}
async function closeQuickWindow(){
  if(!detachedTabId)return;
  try{const win=await API.windows.getCurrent();if(win?.type==='popup')await API.windows.remove(win.id)}
  catch{notice('Message queued. You can close this window.');}
}
function scheduleAutoClose(){if(!detachedTabId)return;
  clearTimeout(closeTimer);
  closeTimer=setTimeout(()=>{closeTimer=0;void closeQuickWindow()},3500);
}
function renderFiles(){
  $('file-count').textContent=files.length?`${files.length} file${files.length===1?'':'s'} selected`:'No files selected';
  const list=$('file-list');list.replaceChildren();
  for(const f of files){const row=document.createElement('div'),label=document.createElement('span'),remove=document.createElement('button');
    row.className='attached-file';label.textContent=`${f.name} (${(f.size/1048576).toFixed(1)} MB)`;
    remove.type='button';remove.textContent='Remove';remove.setAttribute('aria-label',`Remove ${f.name}`);
    remove.onclick=async()=>{try{await CQFiles.remove(f.id);files=files.filter(x=>x.id!==f.id);saveFiles();renderFiles()}catch(e){notice(e.message,true)}};
    row.append(label,remove);list.append(row);
  }
}
function saveFiles(){if(fileDraftKey)localStorage.setItem(fileDraftKey,JSON.stringify(files))}
async function restoreFiles(){const key=`cq-popup-files:${tab?.id||'unknown'}`;if(key===fileDraftKey)return;
  fileDraftKey=key;let stored=[];try{stored=JSON.parse(localStorage.getItem(key)||'[]')}catch{}
  files=[];for(const f of Array.isArray(stored)?stored:[])if(f?.id&&await CQFiles.get(f.id))files.push(f);
  saveFiles();renderFiles();
}
function notice(t, bad = false) {
  const n = $("notice");
  clearTimeout(noticeTimer);
  n.textContent = t;
  n.classList.toggle("bad", bad);
  n.classList.toggle("show", !!t);
  if (t)
    noticeTimer = setTimeout(() => {
      n.textContent = "";
      n.classList.remove("show", "bad");
    }, 5000);
}
async function refresh() {
  state = await call({ type: "state" });
  if(detachedTabId)tab=await API.tabs.get(detachedTabId).catch(()=>null);
  else [tab] = await API.tabs.query({ active: true, currentWindow: true });
  restoreDraft();
  await restoreFiles();
  current = state.targets.find(
    (t) =>
      t.tab_id === tab?.id &&
      t.url === String(tab?.url || "").replace(/\/+$/, ""),
  );
  $("version").textContent = "Version " + API.runtime.getManifest().version;
  $("where").textContent = tab?.title || "Open a conversation tab";
  $("target").textContent = current
    ? `${current.service} · ${current.container_label} · ${current.model || "Model unknown"}`
    : "This tab is not confirmed yet.";
  $("target-section").classList.toggle("confirmed", !!current);
  const n = state.jobs.filter(
    (j) => j.status === "pending" || j.status === "running",
  ).length;
  $("queue").textContent = n
    ? `${n.toLocaleString("en-US")} messages queued`
    : "Queue is empty.";
  $("pause").textContent = state.paused ? "Resume" : "Pause queue";
}
$("bind").onclick = async () => {
  try {
    const r = await call({
      type: "bind",
      tabId: tab.id,
      label: $("label").value,
      modelLock: $("lock").checked,
    });
    if(!r?.target)throw new Error('Could not confirm the destination. Try again.');
    current = r.target;
    notice("Destination confirmed.");
    await refresh();
  } catch (e) {
    notice(e.message, true);
  }
};
$("test").onclick = async () => {
  try {
    if (!current) throw new Error("Confirm this tab first.");
    const r = await call({ type: "test-target", id: current.id });
    notice(r.detail, !r.ok);
  } catch (e) {
    notice(e.message, true);
  }
};
$("add").onclick = async () => {
  try {
    if (!current) throw new Error("Confirm this tab first.");
    if(files.length)for(const f of files)if(!await CQFiles.get(f.id))throw new Error(`Attachment ${f.name} is no longer available. Remove and select it again.`);
    const at = new Date($("at").value).getTime();
    const queued=await call({
      type: "add-jobs",
      payload: {
        projectId: "inbox",
        targetId: current.id,
        messages: [{ text: $("message").value, files: files.map(f=>({...f})) }],
        mode: "time",
        times: [at],
        gapSec: 5,
        maxWaitMinutes: 120,
        deadlineMinutes: 30,
      },
    });
    if(!queued?.jobs?.length)throw new Error('The queue did not confirm this message. Please check the dashboard.');
    files=[];saveFiles();renderFiles();
    $('message').value='';saveDraft();
    notice('Message added to queue. Closing in a moment…');
    try{await refresh();scheduleAutoClose()}catch{notice('Message queued, but the status could not refresh. Check the dashboard.',true)}
  } catch (e) {
    notice(e.message, true);
  }
};
$("pick-file").onclick=()=>$("file-input").click();
$("file-input").onchange=async()=>{const chosen=[...$("file-input").files];$("file-input").value='';
  if(files.length+chosen.length>5)return notice('Up to 5 files per message are allowed.',true);
  if(files.reduce((n,f)=>n+f.size,0)+chosen.reduce((n,f)=>n+f.size,0)>100*1048576)return notice('Total files per message must not exceed 100 MB.',true);
  try{for(const f of chosen){files.push(await CQFiles.put(f));saveFiles();renderFiles()}}catch(e){notice(e.message,true)}
};
document.querySelectorAll("[data-min]").forEach(
  (b) =>
    (b.onclick = () => {
      $("at").value = localValue(Date.now() + Number(b.dataset.min) * 60000);
      saveDraft();updateCountdown();
    }),
);
$("pause").onclick = async () => {
  await call({ type: "pause", value: !state.paused });
  await refresh();
};
$("dashboard").onclick = async () => {cancelAutoClose();await API.runtime.openOptionsPage();await closeQuickWindow()};
for(const event of ['pointerdown','keydown','input','change'])document.addEventListener(event,cancelAutoClose,true);
$("at").value = localValue(Date.now() + 5 * 3600000);
for(const id of ['message','at','label','lock'])$(id).addEventListener(id==='lock'?'change':'input',()=>{saveDraft();if(id==='at')updateCountdown()});
$("at").addEventListener('change',()=>{saveDraft();updateCountdown()});
setInterval(updateCountdown,1000);updateCountdown();
refresh().catch((e) => notice(e.message, true));
