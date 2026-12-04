'use strict';
const API = globalThis.browser ?? globalThis.chrome;
const VERSION = API.runtime.getManifest().version;
const PREP_MS = 75000, MAX_JOBS = 500, MAX_HISTORY = 500;
const ALARM_PREFIX = 'cq-job:', SCAN_ALARM = 'cq-scan'; // legacy scan alarm, cleared at startup
const DEFAULTS = {schema:2,paused:false,projects:[{id:'inbox',name:'Inbox'}],targets:[],jobs:[],history:[],templates:[
  {id:'continue',name:'Continue',text:'Continue from where you left off.'},
  {id:'review',name:'Review and revise',text:'Review your previous answer, fix any issues, and continue.'}
],settings:{limitAuto:false,notifications:'problems',theme:'system'}};
const running = new Set();
let stateWrite = Promise.resolve(), alarmWrite = Promise.resolve();
const norm = p => p.replace(/\/+$/, '') || '/';
const serviceFor = u => {
  const chatGPTConversation = /^\/c\/[A-Za-z0-9_-]+\/?$/.test(u.pathname) || /^\/g\/[A-Za-z0-9_-]+\/c\/[A-Za-z0-9_-]+\/?$/.test(u.pathname);
  if (u.origin === 'https://chatgpt.com' && chatGPTConversation) return 'ChatGPT';
  if (u.origin === 'https://claude.ai' && /^\/chat\/[A-Za-z0-9_-]+\/?$/.test(u.pathname)) return 'Claude';
  return '';
};
const safeURL = raw => { const u = new URL(raw); if (!serviceFor(u)) throw new Error('Open a ChatGPT or Claude conversation.'); return u.origin + norm(u.pathname); };
const clone = v => JSON.parse(JSON.stringify(v));
// Remove legacy account identifiers from targets, job snapshots and restored backups.
function sanitizeTarget(t) {
  if (t && typeof t === 'object' && Object.prototype.hasOwnProperty.call(t,'account_marker')) {
    delete t.account_marker;
    t.document_token='';
  }
}
function sanitizeState(s) {
  for (const t of s.targets || []) sanitizeTarget(t);
  for (const j of s.jobs || []) sanitizeTarget(j.target);
  for (const n of s.suggestions || []) if(n && typeof n==='object') n.text='The site reports a usage limit.';
  for (const j of [...(s.jobs || []), ...(s.history || [])]) {
    if(typeof j.detail==='string' && j.detail.startsWith('The site reports a usage limit')) {
      j.detail=j.detail.replace(/: «[^»]*»/g,'');
    }
  }
  return s;
}
async function getState() {
  const raw = (await API.storage.local.get('state')).state || {};
  const s = {...clone(DEFAULTS),...raw,settings:{...DEFAULTS.settings,...(raw.settings||{})}};
  if (!Array.isArray(s.projects)||!s.projects.length) s.projects=clone(DEFAULTS.projects);
  for(const k of ['targets','jobs','history','templates']) if(!Array.isArray(s[k]))s[k]=clone(DEFAULTS[k]);
  return sanitizeState(s);
}
async function putState(s) { s.schema=2; await API.storage.local.set({state:sanitizeState(s)}); return s; }
function mutate(fn) {
  const operation=stateWrite.then(async()=>{const s=await getState();const result=await fn(s);await putState(s);return result;});
  stateWrite=operation.then(()=>undefined,()=>undefined);
  return operation;
}
async function updateJob(id, change) { return mutate(s=>{const j=s.jobs.find(x=>x.id===id);if(!j)return false;Object.assign(j,change,{updatedAt:Date.now()});return true;}); }
async function inject(tabId,args){await API.tabs.executeScript(tabId,{file:'page-task.js'});return API.tabs.sendMessage(tabId,{type:'cq-page-task',args});}
async function containerLabel(id){if(id==='firefox-default')return 'Default';try{return (await API.contextualIdentities.get(id)).name||id}catch{return id}}
async function inspect(tabId,bind=false){
  const tab=await API.tabs.get(tabId);if(tab.incognito||tab.discarded||tab.status!=='complete')throw new Error('The tab is not ready.');
  const url=safeURL(tab.url),service=serviceFor(new URL(url));
  const r=await inject(tabId,{inspect:true,bind_session:bind,url,service});if(r?.status!=='context')throw new Error(r?.detail||'The page is not ready.');
  const d=JSON.parse(r.detail);if(bind&&(!d.document_token||!d.composer))throw new Error('The signed-in account or message composer is not ready.');
  return {...d,tab_id:tabId,container_id:tab.cookieStoreId||'firefox-default',container_label:await containerLabel(tab.cookieStoreId||'firefox-default'),url,service,title:tab.title||service};
}
function sameTab(tab,target){try{return !!tab&&!tab.incognito&&!tab.discarded&&tab.id===target.tab_id&&(tab.cookieStoreId||'firefox-default')===target.container_id&&safeURL(tab.url)===target.url}catch{return false}}
async function liveTarget(target){
  const tab=await API.tabs.get(target.tab_id).catch(()=>null);if(!sameTab(tab,target))throw new Error('The confirmed tab or Container has closed or changed.');
  const live=await inspect(tab.id);if(!live.document_token||live.document_token!==target.document_token)throw new Error('The tab was reloaded. Confirm the destination again.');

  if(target.model_lock&&(!live.model||live.model!==target.model))throw new Error('The selected model changed.');return {tab,live};
}
function nextRepeat(rep,after){
  if(!rep)return 0;const end=Number(rep.endAt)||0;if(end&&after>end)return 0;if(rep.maxRuns&&rep.runs>=rep.maxRuns)return 0;
  if(rep.kind==='every')return after+Math.max(5,Number(rep.everyMinutes)||60)*60000;
  const times=(rep.times||['09:00']).slice().sort(),days=new Set(rep.days||[]);let d=new Date(after+60000);d.setSeconds(0,0);
  for(let i=0;i<370;i++){const day=d.getDay();if(!days.size||days.has(day)){for(const hm of times){const [h,m]=hm.split(':').map(Number),c=new Date(d);c.setHours(h,m,0,0);if(c.getTime()>after&&(!end||c.getTime()<=end))return c.getTime();}}d.setDate(d.getDate()+1);d.setHours(0,0,0,0);}return 0;
}
async function finishOccurrence(job,result){
  const updated=await mutate(s=>{const j=s.jobs.find(x=>x.id===job.id);if(!j)return null;
    const msg=j.messages[j.cursor||0];s.history.unshift({id:crypto.randomUUID(),jobId:j.id,projectId:j.projectId,targetId:j.targetId,service:j.target.service,text:msg?.text||'',at:Date.now(),status:result.status,detail:result.detail||''});s.history=s.history.slice(0,MAX_HISTORY);
    if(j.status==='cancelled')return clone(j);
    if(result.status==='sent'&&(j.cursor||0)+1<j.messages.length){j.cursor=(j.cursor||0)+1;j.at=Date.now()+1000;j.status='pending';j.afterReply=true;j.detail='Waiting for the reply before the next message';}
    else if(result.status==='sent'&&j.repeat){j.repeat.runs=(j.repeat.runs||0)+1;const at=nextRepeat(j.repeat,Date.now());if(at){j.cursor=0;j.at=at;j.status='pending';j.afterReply=false;j.detail='Next occurrence scheduled.';}else{j.status='completed';j.detail='Repeating schedule finished.';}}
    else{j.status=result.status;j.detail=result.detail||'';j.until_ms=result.until_ms||0;}
    j.updatedAt=Date.now();return clone(j);
  });if(updated)await notify(updated);await rebuild();
}
async function notify(j){const s=await getState(),mode=s.settings.notifications;if(mode==='off'||(mode==='problems'&&['sent','completed'].includes(j.status)))return;try{await API.notifications.create('cq-'+j.id,{type:'basic',iconUrl:API.runtime.getURL('icons/icon-96.png'),title:j.status==='sent'?'Message sent':'ChatQueue needs your attention',message:(j.detail||j.messages?.[j.cursor||0]?.text||'').slice(0,180)})}catch{}}
async function execute(id){
  if(running.has(id))return;running.add(id);let job;
  try{
    const s=await getState();job=s.jobs.find(x=>x.id===id);if(!job||job.status!=='pending'||s.paused)return;
    const deadline=(job.deadlineMinutes||30)*60000;if(Date.now()>job.at+deadline){if(job.repeat){job.repeat.runs=(job.repeat.runs||0)+1;const at=nextRepeat(job.repeat,Date.now());await updateJob(id,at?{at,status:'pending',cursor:0,detail:'Missed occurrence skipped; next one scheduled.'}:{status:'missed',detail:'Final occurrence missed.'});}else await updateJob(id,{status:'missed',detail:'Deadline passed; the message was not sent.'});return;}
    await updateJob(id,{status:'running',detail:'Checking destination'});job=(await getState()).jobs.find(x=>x.id===id);
    const {tab}=await liveTarget(job.target),message=job.messages[job.cursor||0];if(!message)throw new Error('Message for this occurrence was not found.');
    const result=await inject(tab.id,{id:job.id,token:job.token,kind:'send',service:job.target.service,url:job.target.url,message:message.text,sendAt:Math.max(Date.now()+1800,job.at),afterReply:!!job.afterReply,gapSec:job.gapSec||5,maxWaitMs:(job.maxWaitMinutes||120)*60000,files:message.files||[],target:job.target});
    const out=result&&typeof result.status==='string'?result:{status:'review',detail:'Page result is uncertain; check manually.'};
    if(out.status==='aborted')out.status='blocked';
    const latest=await getState();if(out.status==='limited'&&latest.settings.limitAuto&&out.until_ms>Date.now()&&out.confidence==='high'){await updateJob(id,{status:'pending',at:out.until_ms+90000,detail:'Rescheduled after usage limit resets.'});await rebuild();return;}
    await finishOccurrence(job,out);
  }catch(e){if(job)await finishOccurrence(job,{status:'blocked',detail:String(e.message||e)});}
  finally{running.delete(id);await rebuild();}
}
function rebuild(){const operation=alarmWrite.then(doRebuild);alarmWrite=operation.then(()=>undefined,()=>undefined);return operation;}
async function doRebuild(){
  const s=await getState(),now=Date.now();
  if(CQFiles?.prune){const keep=new Set();for(const j of s.jobs)if(['pending','running','blocked','limited','review','missed'].includes(j.status))for(const m of j.messages||[])for(const f of m.files||[])if(f.id)keep.add(f.id);await CQFiles.prune(keep);}
  for(const a of await API.alarms.getAll())if(a.name.startsWith(ALARM_PREFIX))await API.alarms.clear(a.name);
  if(s.paused)return;
  for(const j of s.jobs){if(j.status!=='pending'||running.has(j.id))continue;const wake=Math.max(now+100,j.at-PREP_MS);if(wake<=now+500)void execute(j.id);else await API.alarms.create(ALARM_PREFIX+j.id,{when:wake});}
}
async function recover(){await mutate(s=>{for(const j of s.jobs)if(j.status==='running'){j.status='review';j.detail='Firefox closed during a send. Check manually to avoid duplicate delivery.';}});await API.alarms.clear(SCAN_ALARM);await rebuild();}
async function scanLimits(){
  const state=await getState(),suggestions=[];
  const tabs=[];for(const target of state.targets){try{const {tab}=await liveTarget(target);if(!tabs.some(t=>t.id===tab.id))tabs.push(tab)}catch{}}
  for(const t of tabs.slice(0,20)){if(t.incognito||t.discarded||t.status!=='complete')continue;try{const u=new URL(t.url),service=serviceFor(u);if(!service)continue;const r=await inject(t.id,{scan:true,service});const d=r?.detail&&JSON.parse(r.detail);if(d?.text)suggestions.push({id:crypto.randomUUID(),tab_id:t.id,url:safeURL(t.url),service,text:'The site reports a usage limit.',until:d.until||0,confidence:d.confidence,seenAt:Date.now()});}catch{}}
  await mutate(s=>{s.suggestions=suggestions;});await setBadge(suggestions.length);
}
async function setBadge(n){try{await API.browserAction.setBadgeText({text:n?String(n):''});await API.browserAction.setBadgeBackgroundColor({color:'#d97706'})}catch{}}
async function fileChunk(id,offset,length){const f=await CQFiles.get(id);if(!f)throw new Error('Local file was not found.');const u=new Uint8Array(await f.blob.slice(offset,offset+length).arrayBuffer());let bin='';for(let i=0;i<u.length;i+=0x8000)bin+=String.fromCharCode(...u.subarray(i,i+0x8000));return btoa(bin)}
async function exportData(){const s=await getState();return {format:'ChatQueue-Firefox',version:2,exportedAt:new Date().toISOString(),state:{...s,jobs:s.jobs.map(j=>({...j,messages:j.messages.map(m=>({...m,files:[]}))}))}};}
API.runtime.onMessage.addListener((msg,sender)=>{
  if(sender.id&&sender.id!==API.runtime.id)return;
  if(msg?.type==='cq-sleep')return new Promise(r=>setTimeout(()=>r({ok:true}),Math.max(0,Math.min(5000,msg.ms|0))));
  if(msg?.type==='cq-activate'&&sender.tab){void API.tabs.update(sender.tab.id,{active:true});return Promise.resolve({ok:true});}
  if(msg?.type==='cq-file')return fileChunk(msg.file,msg.offset|0,msg.length|0).then(data=>({ok:true,data}),e=>({ok:false,error:e.message}));
  if(msg?.type==='cq-gate'||msg?.type==='cq-ready')return(async()=>{await stateWrite;const s=await getState(),j=s.jobs.find(x=>x.id===msg.id),tab=sender.tab&&await API.tabs.get(sender.tab.id).catch(()=>null);return{ok:!s.paused&&!!j&&j.status==='running'&&j.token===msg.token&&sameTab(tab,j.target)}})();
  // An extension page opened in its own tab/window also has sender.tab.
  // Allow our own pages to use UI commands, while keeping content scripts out.
  if(sender.tab&&!(typeof sender.url==='string'&&sender.url.startsWith(API.runtime.getURL(''))))return;
  switch(msg?.type){
    case'state':return getState();
    case'chat-tabs':return(async()=>{const tabs=await API.tabs.query({url:['https://chatgpt.com/*','https://claude.ai/*']}),out=[];for(const t of tabs){try{const url=safeURL(t.url);out.push({id:t.id,url,title:t.title||serviceFor(new URL(url)),service:serviceFor(new URL(url)),container_id:t.cookieStoreId||'firefox-default',container_label:await containerLabel(t.cookieStoreId||'firefox-default'),lastAccessed:t.lastAccessed||0})}catch{}}return out.sort((a,b)=>b.lastAccessed-a.lastAccessed)})();
    case'bind':return(async()=>{const c=await inspect(msg.tabId,true),target={id:crypto.randomUUID(),tab_id:c.tab_id,container_id:c.container_id,container_label:c.container_label,url:c.url,service:c.service,document_token:c.document_token,model:c.model||'',model_lock:!!msg.modelLock,label:String(msg.label||c.title||c.service).slice(0,80),title:c.title};await mutate(s=>{const old=s.targets.findIndex(t=>t.url===target.url&&t.container_id===target.container_id);if(old>=0){target.id=s.targets[old].id;s.targets[old]=target}else s.targets.unshift(target);});return{target}})();
    case'test-target':return(async()=>{const s=await getState(),t=s.targets.find(x=>x.id===msg.id);if(!t)throw new Error('Destination not found.');const {tab}=await liveTarget(t),r=await inject(tab.id,{kind:'test',url:t.url,service:t.service,target:t});return{ok:r?.status==='test_passed',detail:r?.detail||'Check failed.'}})();
    case'add-jobs':return(async()=>{const p=msg.payload||{};const jobs=await mutate(s=>{const target=s.targets.find(t=>t.id===p.targetId);if(!target)throw new Error('Select a destination.');const messages=(p.messages||[]).filter(m=>String(m.text||'').trim());if(!messages.length)throw new Error('At least one text message is required; files may accompany text.');for(const m of messages)if(String(m.text||'').length>32000)throw new Error('Message text is too long.');const ats=p.mode==='after_reply'?[Date.now()+5000]:p.mode==='repeat'?[nextRepeat(p.repeat,Date.now())]:(p.times||[]);if(!ats.length||!ats[0])throw new Error('Choose a send time.');const jobs=[];for(const at0 of ats){const at=Number(at0);if(!Number.isFinite(at)||at<Date.now()+3000||at>Date.now()+366*86400000)throw new Error('Invalid send time.');const j={id:crypto.randomUUID(),token:crypto.randomUUID(),projectId:p.projectId||'inbox',targetId:target.id,target:{...target},messages:clone(messages),cursor:0,at,status:'pending',detail:'',mode:p.mode||'time',afterReply:p.mode==='after_reply',gapSec:Number(p.gapSec)||5,maxWaitMinutes:Number(p.maxWaitMinutes)||120,deadlineMinutes:Number(p.deadlineMinutes)||30,repeat:p.repeat||null,createdAt:Date.now(),updatedAt:Date.now()};s.jobs.unshift(j);jobs.push(j);}s.jobs=s.jobs.slice(0,MAX_JOBS);return jobs;});await rebuild();return{jobs}})();
    case'job-action':return(async()=>{const allowed=['cancel','delete','retry'];if(!allowed.includes(msg.action))throw new Error('Invalid action.');await mutate(s=>{const i=s.jobs.findIndex(j=>j.id===msg.id);if(i<0)throw new Error('Message not found.');const j=s.jobs[i];if(msg.action==='delete')s.jobs.splice(i,1);if(msg.action==='cancel'){j.status='cancelled';j.detail='Cancelled by user.';}if(msg.action==='retry'){if(!['blocked','missed','limited','review'].includes(j.status))throw new Error('This message cannot be retried.');const t=s.targets.find(x=>x.id===j.targetId);if(!t)throw new Error('Confirm the destination again.');j.target={...t};j.token=crypto.randomUUID();j.at=Number(msg.at)||Date.now()+60000;j.status='pending';j.detail='';}});await rebuild();return{ok:true}})();
    case'pause':return mutate(s=>{s.paused=!!msg.value;}).then(async()=>{await rebuild();return{ok:true}});
    case'settings':return mutate(s=>Object.assign(s.settings,msg.value||{})).then(()=>({ok:true}));
    case'project-add':return mutate(s=>{const name=String(msg.name||'').trim().slice(0,60);if(!name)throw new Error('Project name is required.');const p={id:crypto.randomUUID(),name};s.projects.push(p);return p;});
    case'template-add':return mutate(s=>{const text=String(msg.text||'').trim();if(!text)throw new Error('Template text is empty.');const t={id:crypto.randomUUID(),name:String(msg.name||'My template').slice(0,50),text};s.templates.push(t);return t;});
    case'target-remove':return mutate(s=>{s.targets=s.targets.filter(t=>t.id!==msg.id);return{ok:true}});
    case'export':return exportData();
    case'import':return(async()=>{const d=msg.data;if(d?.format!=='ChatQueue-Firefox'||d.version!==2||!d.state)throw new Error('Invalid backup file.');await mutate(s=>{s.projects=d.state.projects||s.projects;s.templates=d.state.templates||s.templates;s.targets=[];s.jobs=(d.state.jobs||[]).map(j=>({...j,status:'review',detail:'After restoring, confirm the destination again and review the message.'}));s.history=d.state.history||[];});await rebuild();return{ok:true}})();
    case'clear-history':return mutate(s=>{s.history=[];return{ok:true}});
    case'scan':return scanLimits().then(()=>({ok:true}));
  }
});
API.alarms.onAlarm.addListener(a=>{if(a.name.startsWith(ALARM_PREFIX))void rebuild();});
// Open the compact composer as a normal extension window. A toolbar popup
// unloads when Firefox's native file picker takes focus, losing the selection.
const quickWindows=new Map(),openingQuickTabs=new Set();
API.browserAction.onClicked.addListener(tab=>(async()=>{
  if(!Number.isInteger(tab?.id)||openingQuickTabs.has(tab.id))return;
  openingQuickTabs.add(tab.id);
  try{
  const existing=quickWindows.get(tab.id);
  if(existing){try{await API.windows.update(existing,{focused:true});return}catch{quickWindows.delete(tab.id)}}
  const host=await API.windows.get(tab.windowId),width=430,height=700;
  const win=await API.windows.create({url:API.runtime.getURL(`popup.html?targetTabId=${tab.id}`),type:'popup',width,height,
    left:Math.round(host.left+Math.max(0,host.width-width)),top:Math.round(host.top+70),focused:true});
  if(win?.id!=null)quickWindows.set(tab.id,win.id);
  }finally{openingQuickTabs.delete(tab.id)}
})().catch(e=>console.error('Unable to open ChatQueue:',e)));
API.windows.onRemoved.addListener(id=>{for(const [tabId,winId] of quickWindows)if(winId===id)quickWindows.delete(tabId)});
API.runtime.onStartup.addListener(()=>void recover());API.runtime.onInstalled.addListener(()=>void recover());
API.tabs.onUpdated.addListener((id,c)=>{if(c.status==='complete')void mutate(s=>{for(const t of s.targets)if(t.tab_id===id)t.document_token='';});});
void recover();
