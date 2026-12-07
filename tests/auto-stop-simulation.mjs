import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const source=fs.readFileSync(new URL('../content.js',import.meta.url),'utf8');
const slice=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+1);assert.ok(i>=0&&j>i);return source.slice(i,j);};
const context=vm.createContext({normalizeRepeatRemaining:v=>v==='unlimited'?v:v||1,isVisible:n=>!n.hidden,isCqsUi:()=>false});
vm.runInContext(slice('  function autoStopInstruction(', '  // A native click can allocate')+
  slice('  function hasAutoStopMarker(', '  function lengthLimitedHeadCompleted(')+
  '\nthis.api={autoStopInstruction,composeRolloverMessage,planRollover,compatibleRolloverDraft,hasAutoStopMarker,markAutoStopReached};',context);
const {autoStopInstruction,composeRolloverMessage,planRollover,compatibleRolloverDraft,hasAutoStopMarker,markAutoStopReached}=context.api;
const saved={rolloverId:'id',pausedReason:'error',newConversationMessage:'Continue PLAN',autoStopEnabled:true,queue:[{id:'a',text:'next',status:'pending',repeatRemaining:'unlimited'}]};
const target=planRollover(saved,'id','draft-tab:1').target;
assert.equal(target.newConversationMessage,saved.newConversationMessage);
assert.equal(target.autoStopEnabled,true);
assert.equal(target.queue[0].text,'Continue PLAN\n\n'+autoStopInstruction());
assert.equal(target.queue[1].repeatRemaining,'unlimited');
assert.equal(composeRolloverMessage({...saved,newConversationMessage:target.queue[0].text}),target.queue[0].text);
assert.equal(composeRolloverMessage({...saved,autoStopEnabled:false}),'Continue PLAN');
assert.equal(composeRolloverMessage({...saved,newConversationMessage:''}),'');
assert.equal(compatibleRolloverDraft({queue:[]},saved),true);
assert.equal(compatibleRolloverDraft({queue:[],autoStopEnabled:true},{...saved,autoStopEnabled:false}),false);
assert.equal(compatibleRolloverDraft({queue:[],pausedReason:'condition-met'},saved),false);
const mark='[CHATQUEUE:DONE]';
const node=(text,{quoted=false,hidden=false,child=null,roots=[]}={})=>({innerText:text,hidden,closest:()=>quoted?{}:null,querySelector:()=>child,querySelectorAll:sel=>sel.startsWith('.markdown')?roots:child?[child]:[]});
assert.equal(hasAutoStopMarker(node(mark)),true);
assert.equal(hasAutoStopMarker(node('All done.\n'+mark)),true);
assert.equal(hasAutoStopMarker(node('Example '+mark)),false);
assert.equal(hasAutoStopMarker(node(mark+'\nMore remains')),false);
assert.equal(hasAutoStopMarker(node(mark,{quoted:true})),false);
assert.equal(hasAutoStopMarker(node(mark,{child:node(mark,{quoted:true})})),false);
assert.equal(hasAutoStopMarker(node(mark,{hidden:true})),false);
assert.equal(hasAutoStopMarker(node(mark,{roots:[node('Still working')]})),false);
const stopped={queue:saved.queue,autoRunArmed:true};
markAutoStopReached(stopped);
assert.equal(stopped.pausedReason,'condition-met');
assert.equal(stopped.autoRunArmed,false);
assert.equal(stopped.queue,saved.queue);
console.log('Auto Stop helper tests passed');

const editSource=slice('  function autoStopEditBlock(', '  function renderAutoStopSettings(');
const editContext=vm.createContext({Date});
vm.runInContext(editSource+'\nthis.editApi={autoStopEditBlock,autoStopEditable};',editContext);
const {autoStopEditBlock,autoStopEditable}=editContext.editApi;
const idle={initialized:true,scopeKey:'conversation:fixture',queue:[]};
const running={...idle,running:true,runPromise:{},activeRunScope:idle.scopeKey,leaseScope:idle.scopeKey,leaseToken:'valid',leaseExpiresAt:Date.now()+60000};
assert.equal(autoStopEditable(idle),true);
assert.equal(autoStopEditable(running),true);
assert.equal(autoStopEditable({...running,leaseInterrupted:true}),false);
assert.equal(autoStopEditable({...running,leaseExpiresAt:0}),false);
assert.equal(autoStopEditable({...running,leaseScope:'other'}),false);
assert.equal(autoStopEditable({...running,abort:true}),false);
assert.equal(autoStopEditable({...running,autoStopSaving:true}),false);
assert.equal(autoStopEditable({...running,rolloverDraft:{id:'transfer'}}),false);
assert.equal(autoStopEditable({...idle,queue:[{kind:'rollover'}]}),false);
assert.equal(autoStopEditable({...idle,runPromise:{}}),false);
assert.equal(autoStopEditable({...idle,reloadRecoveryCandidate:{scope:idle.scopeKey}}),false);
assert.equal(autoStopEditable({...idle,storageFault:true}),false);
assert.ok(autoStopEditBlock({...running,scopeSwitching:true}).includes('switching'));
assert.ok(source.includes('data-cqs-action="toggle-auto-stop"'));
assert.ok(source.includes('enabled?"Disable Auto Stop":"Enable Auto Stop"'));

const saveSource=slice('  async function changeAutoStopSetting(', '  function renderRolloverSettings(');
const activeState={...running,autoStopEnabled:false,queue:[{id:'next',repeatRemaining:'unlimited'}]};
const snapshots=[];
const activeContext=vm.createContext({
  state:activeState,autoStopEditable:()=>autoStopEditable(activeState),getScopeKeyForLocation:()=>idle.scopeKey,
  storageSet:async(value,scope)=>{snapshots.push({enabled:value.autoStopEnabled,scope,queue:value.queue});return true;},
  renderUi:()=>{},showToast:()=>{}
});
vm.runInContext(saveSource+'\nthis.change=changeAutoStopSetting;',activeContext);
await activeContext.change(true);
assert.equal(activeState.autoStopEnabled,true);
assert.equal(activeState.autoStopSaving,false);
assert.equal(activeState.running,true);
assert.equal(snapshots[0].queue,activeState.queue);
await activeContext.change(false);
assert.equal(activeState.autoStopEnabled,false);
assert.deepEqual(snapshots.map(x=>x.enabled),[true,false]);
console.log('Auto Stop active queue editing tests passed');
