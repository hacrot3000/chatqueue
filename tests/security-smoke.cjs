/* Run: node tests/security-smoke.cjs. Source-level fixtures, no real requests. */
async function runChecks(read, URLCtor = URL) {
  const results = [];
  const check = (name, value) => { if (!value) throw new Error(name); results.push(name); };
  const load = p => read(p).replace(/\r\n/g, "\n");
  const js = ["background.js","content.js","export/conversation-api.js","export/recent-files.js","export/direct-download.js","export/archive-export.js","export/conversation-export.js","export/handoff-prompt.js","export/custom-prompts.js","export/markdown-converter.js","export/zip-writer.js","i18n.js","queue-settings.js","popup/popup.js"];
  for (const path of js) { new Function(load(path)); check("syntax " + path, true); }
  const bg = load("background.js"), content = load("content.js"), capi = load("export/conversation-api.js");
  {
  const missingSource=extract(content,"  function missingResponseRecoveryEvidence(","  async function waitForResponseFinished(");
  const ev={scope:"conversation:abcdefgh",path:"/c/abcdefgh",key:"user:id:fixture:4:abc"};
  const observed={...ev,since:1000,ticks:4};
  const f=new Function(missingSource+";return {missingResponseRecoveryDecision,responseWatchdogDue};")();
  const decide=f.missingResponseRecoveryDecision;
  check("missing response needs stable exact receipt",decide(null,ev,{},61000)==="observe"&&decide(observed,{...ev,key:"other"},{},61000)==="observe"&&decide(observed,null,{},61000)==="reset");
  check("missing response is resent after 60 seconds of stable terminal evidence",decide(observed,ev,{},60999)==="wait"&&decide(observed,ev,{},61000)==="resend"&&decide({...observed,ticks:2},ev,{},61000)==="wait");
  check("old exhausted refresh budget recovers after short verification",decide(observed,ev,{missingResponseReloads:2},3499)==="wait"&&decide(observed,ev,{missingResponseReloads:2},3500)==="resend");
  check("30 minute watchdog uses persisted attempt timestamp",!f.responseWatchdogDue({submittedAt:1000},1800999)&&f.responseWatchdogDue({submittedAt:1000},1801000)&&!f.responseWatchdogDue({},1801000));
  }
  {
    const src=extract(content,"  function missingResponseRecoveryDecision(","  async function waitForResponseFinished(");
    const scope="conversation:abcdefgh",path="/c/abcdefgh",key="user:id:execute:13:abcd";
    const submission={submittedAt:1000,acceptedUserKey:key,scopeKey:scope,path};
    const row={id:"rollover-execute",kind:"rollover",bootstrapPhase:"execute",status:"awaiting-response",text:"hãy thực hiện",repeatRemaining:1,submission};
    const tail={id:"q",text:"tiếp",repeatRemaining:"unlimited",status:"pending"};
    const state={queue:[row,tail],scopeKey:scope,activeRunScope:scope,leaseScope:scope,leaseToken:"token",leaseExpiresAt:9999999,running:true};
    let now=1801000,active=false,complete=false,liveKey=key,composer="",signature="",writes=[],clicks=0,owned=true,stopAvailable=true;
    const stop={isConnected:true,click:()=>{clicks++;active=false;}};
    const env={state,Date:{now:()=>now},location:{pathname:path},navigator:{onLine:true},document:{readyState:"complete",querySelectorAll:()=>[]},
      isConversationScope:()=>true,nativeRetryOwnsQueue:()=>owned&&row.status==="awaiting-response"&&state.running&&!state.abort,
      isConversationViewCurrent:()=>true,manualPasteBlocksComposer:()=>false,findConversationLimitNotice:()=>null,
      getActiveDictationControl:()=>false,getTranscriptionIndicator:()=>false,acceptedSubmissionKey:()=>liveKey,
      getComposerInput:()=>({closest:()=>null}),isVisible:()=>true,isCqsUi:()=>false,isWorkComposer:()=>false,
      getNativeStopButton:()=>active&&stopAvailable?stop:null,getStreamingIndicator:()=>active,getActiveWorkIndicator:()=>false,
      hasStrongIdleComposerControl:()=>!active,hasBusyEvidence:()=>active,getScopeKeyForLocation:()=>scope,
      getTurnIdentity:()=>liveKey,getLatestUserTurn:()=>({}),acceptedPromptTextMatches:()=>true,
      getLastAssistantSignature:()=>signature,getAssistantCompletionControl:()=>complete,normalizeText:v=>String(v||"").trim(),
      getComposerText:()=>composer,composerTextMatches:v=>v===composer,ensureQueueLeaseBeforeSend:async()=>{},
      storageSet:async()=>{writes.push({status:row.status,stop:submission.watchdogStopAt,retry:row.responseRetry?JSON.parse(JSON.stringify(row.responseRetry)):null});return true;},
      captureQueueDiagnostic:()=>{},showToast:()=>{},missingResponseRecoveryEvidence:()=>({scope,path,key})};
    env.QueueHardTimeoutError=class QueueHardTimeoutError extends Error {};
    const f=new Function(...Object.keys(env),src+";return {stageResponseResend,handleResponseDeadline,responseRetryReady,responseWatchdogDue};")(...Object.values(env));
    liveKey="other";check("foreign receipt blocks watchdog resend",!await f.stageResponseResend(submission,"missing-response")&&writes.length===0);liveKey=key;
    for(const scenario of [{complete:true,active:false,stopAvailable:true},{complete:false,active:true,stopAvailable:false},{complete:false,active:true,stopAvailable:true}]) {
      ({complete,active,stopAvailable}=scenario);
      let expired=false;try{await f.handleResponseDeadline(submission);}catch(e){expired=e instanceof env.QueueHardTimeoutError;}
      check("deadline always exits old conversation without native Stop or resend",expired&&writes.length===0&&clicks===0&&row.status==="awaiting-response");
    }
    // Keep legacy staged retry receipts readable for migration from 0.9.87.
    active=false;complete=false;submission.watchdogStopAt=now;
    check("legacy stopped receipt can still be read by compatibility staging",await f.stageResponseResend(submission,"timeout")&&row.status==="pending"&&row.responseRetry.stopped&&row.responseRetry.previousSubmission.acceptedUserKey===key&&row.repeatRemaining===1&&state.queue[1]===tail&&tail.repeatRemaining==="unlimited");
    check("resend is eligible only with exact prior user and idle native controls",f.responseRetryReady(row));
    liveKey="other";check("changed user blocks staged resend",!f.responseRetryReady(row));liveKey=key;
    composer="unrelated";check("manual composer draft blocks staged resend",!f.responseRetryReady(row));composer="";
    state.abort=true;check("user Stop prevents staged resend",!f.responseRetryReady(row));state.abort=false;
    signature="new";check("late changed assistant output prevents duplicate send",!f.responseRetryReady(row));signature="";
    const normalize=v=>v==="unlimited"?v:1;
    const serialized=new Function("state","location","safeFailureCode","normalizeRepeatRemaining",extract(content,"  function serializeQueueState(","  function storageSet(")+";return serializeQueueState;")({}, {pathname:path},v=>v||"",normalize)(state,scope);
    const restored={};
    new Function("state","uid","safeFailureCode","normalizeRepeatRemaining",extract(content,"  function applySavedQueueState(","  async function refreshQueueLimit(")+";return applySavedQueueState;")(restored,()=>"id",v=>v||"",normalize)(JSON.parse(JSON.stringify(serialized)));
    check("staged retry receipt survives reload without consuming queue",restored.queue[0].responseRetry.previousSubmission.acceptedUserKey===key&&restored.queue[1].repeatRemaining==="unlimited");
    row.status="awaiting-response";row.submission=submission;delete row.responseRetry;delete submission.watchdogStopAt;complete=false;writes=[];
    check("idle missing-response recovery sends again without Stop",await f.stageResponseResend(submission,"missing-response")&&row.responseRetry.stopped===false&&writes.length===1);
    check("watchdog reuses normal send pipeline and only completes a logical repetition once",content.includes('if(outcome.completed!=="resend") return outcome;')&&content.includes('return "resend";')&&content.includes("delete item.responseRetry;"));
  }

  {
    // 1cn.json: already accepted record-only Start, final response visible,
    // rendered prompt length changed, deadline elapsed, queue paused.
    const src=extract(content,"  function draftSubmissionRouteMatches(","  async function migrateDraftScopeToConversation(")
      +extract(content,"  function acceptedCompletionEvidence(","  function retryAwaitingDecision(");
    const scope="conversation:abcdefgh",path="/g/g-p-test/c/abcdefgh",key="user:id:ack:1441:abcd";
    const sent={scopeKey:scope,path,acceptedUserKey:key,userKeyBefore:"",knownUserKeyBefore:"",submittedAt:1000,prepared:false};
    const head={id:"rollover-ack",kind:"rollover",bootstrapPhase:"ack",status:"awaiting-response",text:"Start [link](url)\n\nChỉ ghi nhận thông tin, chưa thực hiện",submission:sent};
    const tail={id:"q",status:"pending",text:"tiếp",repeatRemaining:"unlimited"};
    const state={queue:[head,tail],scopeKey:scope,pausedReason:"error",lastFailureCode:"response-watchdog-blocked",initialized:true,autoStopEnabled:true};
    const owner={},other={},user={closest:()=>owner},assistant={closest:()=>sameOwner?owner:other};
    let liveKey=key,scopeNow=scope,complete=true,busy=false,sameOwner=true,draft="",proof=false,proofCalls=0,writes=0,saveOk=true,count=1,now=1802117,retries=0;
    let confirmCalls=0,confirmResult=false,hardExpired=false;
    const env={state,timeoutRolloverReceipt:()=>hardExpired,location:{pathname:path},Date:{now:()=>now},getScopeKeyForLocation:()=>scopeNow,isConversationScope:s=>s.startsWith("conversation:"),
      isDraftScope:s=>String(s||"").startsWith("draft-tab:"),projectSegment:p=>String(p||"").match(/^\/g\/([^/]+)/)?.[1]||"",projectFromConversationPath:p=>String(p||"").match(/^\/g\/([^/]+)\/c\//)?.[1]||"",sameProject:(a,b)=>a===b,
      window:{confirm:()=>{confirmCalls++;return confirmResult;}},
      normalizeText:v=>String(v||"").trim(),getComposerText:()=>draft,manualPasteBlocksComposer:()=>false,isConversationViewCurrent:()=>true,
      isConversationReadyToSubmit:()=>!busy,getNativeStopButton:()=>busy,getStreamingIndicator:()=>false,getActiveWorkIndicator:()=>false,
      getActiveDictationControl:()=>false,getTranscriptionIndicator:()=>false,getLatestUserTurn:()=>user,getLatestAssistantTurn:()=>assistant,
      getTurnIdentity:()=>liveKey,getModernTurnEvidence:()=>({complete}),getConversationTurns:()=>Array.from({length:count},()=>({role:"user"})),
      verifyOriginalPrompt:async()=>{proofCalls++;return proof;},ensureQueueLeaseBeforeSend:async()=>{},storageSet:async()=>{writes++;return saveOk;},
      queueStartPending:()=>false,retryAwaitingResponse:async manual=>{if(manual!==false)throw Error("unexpected manual");retries++;}};
    const f=new Function(...Object.keys(env),src+";return {acceptedCompletionEvidence,completedAcceptedSubmissionKey,reconcileAcceptedCompletion,acceptedResponseRetryCandidate,retryPausedAcceptedResponse};")(...Object.values(env));
    check("same durable accepted key and terminal response complete despite DOM text drift",f.completedAcceptedSubmissionKey(head)===key&&await f.reconcileAcceptedCompletion(head)===key&&proofCalls===0);
    check("completion recovery preserves receipt and Unlimited tail",head.submission===sent&&tail.repeatRemaining==="unlimited"&&state.queue.length===2);
    // Reproduce the actual draft-transfer persistence shape, not a fabricated
    // already-canonicalized receipt. Background transfer requires queue equality.
    sent.scopeKey="draft-tab:7";sent.path="/g/g-p-test/project";
    check("migrated draft receipt is eligible for automatic recovery",f.acceptedResponseRetryCandidate(state,scope,path)&&f.acceptedCompletionEvidence(head)?.migrated);
    saveOk=false;let migrationFailed=false;try{await f.reconcileAcceptedCompletion(head);}catch(_){migrationFailed=true;}
    check("failed migration receipt save preserves original draft scope and path",migrationFailed&&sent.scopeKey==="draft-tab:7"&&sent.path==="/g/g-p-test/project");
    saveOk=true;
    check("exact migrated receipt is canonicalized without API or resending",await f.reconcileAcceptedCompletion(head)===key&&sent.scopeKey===scope&&sent.path===path&&proofCalls===0);
    sent.scopeKey="draft-tab:7";sent.path="/g/g-p-other/project";
    check("another project draft receipt remains blocked",!f.acceptedResponseRetryCandidate(state,scope,path)&&!f.acceptedCompletionEvidence(head));
    sent.scopeKey=scope;sent.path=path;
    busy=true;check("active generation blocks completion recovery",!f.completedAcceptedSubmissionKey(head));busy=false;
    sameOwner=false;check("unrelated assistant response cannot complete accepted prompt",!f.completedAcceptedSubmissionKey(head));sameOwner=true;
    complete=false;check("incomplete native response cannot be consumed",!f.completedAcceptedSubmissionKey(head));complete=true;
    draft="manual";check("unowned composer blocks recovery",!f.completedAcceptedSubmissionKey(head));draft="";
    sent.watchdogStopAt=100;check("partial response stopped by watchdog cannot complete",!f.completedAcceptedSubmissionKey(head));delete sent.watchdogStopAt;
    scopeNow="conversation:other";check("foreign conversation blocks receipt recovery",!f.completedAcceptedSubmissionKey(head));scopeNow=scope;
    liveKey="user:id:ack:1439:dcba";check("changed fingerprint requires exact original server prompt",!await f.reconcileAcceptedCompletion(head)&&proofCalls===1&&sent.acceptedUserKey===key);
    proof=true;saveOk=false;let blocked=false;try{await f.reconcileAcceptedCompletion(head);}catch(_){blocked=true;}
    check("receipt write failure rolls back accepted identity",blocked&&sent.acceptedUserKey===key);
    saveOk=true;check("authoritative prompt proof repairs native key",await f.reconcileAcceptedCompletion(head)===liveKey&&sent.acceptedUserKey===liveKey);
    const repaired=sent.acceptedUserKey;liveKey="user:id:foreign:1439:cccc";count=2;
    check("another user turn cannot impersonate acknowledgement",!await f.reconcileAcceptedCompletion(head)&&sent.acceptedUserKey===repaired);
    count=1;head.bootstrapPhase="execute";check("ordinary execution cannot rebind to another native ID",!await f.reconcileAcceptedCompletion(head));head.bootstrapPhase="ack";
    proof=false;
    check("unattended recovery never asks to override failed proof",!await f.reconcileAcceptedCompletion(head)&&confirmCalls===0);
    check("manual Retry decline preserves receipt",!await f.reconcileAcceptedCompletion(head,true)&&confirmCalls===1&&sent.acceptedUserKey===repaired);
    confirmResult=true;
    check("manual Retry explicitly confirmed sole completed ack is recovered",await f.reconcileAcceptedCompletion(head,true)===liveKey&&sent.acceptedUserKey===liveKey&&confirmCalls===2);
    liveKey=sent.acceptedUserKey;
    check("paused accepted watchdog failure is retryable",f.acceptedResponseRetryCandidate(state,scope,path));
    await f.retryPausedAcceptedResponse();await f.retryPausedAcceptedResponse();
    check("automatic Retry invokes leased reconciliation with 15-second cooldown",retries===1);
    now+=15000;await f.retryPausedAcceptedResponse();check("accepted recovery retries without fixed attempt limit",retries===2);
    state.userStopped=true;now+=15000;await f.retryPausedAcceptedResponse();check("user Stop takes precedence",retries===2);state.userStopped=false;
    state.pausedReason="condition-met";await f.retryPausedAcceptedResponse();check("Auto Stop takes precedence",retries===2);
    state.pausedReason="error";hardExpired=true;now+=15000;await f.retryPausedAcceptedResponse();
    check("expired paused accepted response cannot be retired by automatic DOM recovery",retries===2);
    const waiter=extract(content,"  async function waitForResponseFinished(","  async function sendScheduledText(");
    check("hard timeout precedes DOM reconciliation",waiter.indexOf("throwIfQueueHardTimeout();")>=0&&waiter.indexOf("throwIfQueueHardTimeout();")<waiter.indexOf("await reconcileAcceptedCompletion(state.queue[0])"));
    check("manual Retry and bootstrap completion reuse the accepted completion evidence",content.includes('const completedKey=ready()?await reconcileAcceptedCompletion(item,manual):""')&&content.includes("key=completedAcceptedSubmissionKey(current)||acceptedSubmissionKey(current)"));
  }

  {
    // Same-tab rollover: preserve durable source, navigate only after journal save.
    const scope="conversation:abcdefgh",path="/g/g-p-test/c/abcdefgh",destination="/g/g-p-test/project";
    const journal={id:"tx",scope,sourcePath:path,timeoutRecovery:{id:"row"}};
    const makeHead=()=>({id:"row",status:"prepared",text:"tiếp tục",submission:{prepared:true,userKeyBefore:"u",assistantSignatureBefore:"a"}});
    const fixture=async ({manual=false,attachments=false,changedSnapshot=false,accepted=false,invalidPlan=false,stopped=false,occupied=false,archiveAllowed=false,saveFail=false,changedDuringSave=false,limit=false,busy=false,priorNav=false,dictation=false,foreign=false}={})=>{
      const head=makeHead(),savedHead=makeHead();let cleared=0,opened=0,diagnostics=0,saved=0,reason="",order=[];
      if(changedSnapshot)savedHead.submission.userKeyBefore="other";
      if(accepted)head.submission.acceptedUserKey="accepted";
      const tx={...journal,...(limit?{timeoutRecovery:null}:{}),...(priorNav?{sameTabNavigationAt:9000}:{})};
      const state={queue:[head],scopeKey:scope,tabId:1,rolloverId:tx.id,rolloverJournal:tx,userStopped:stopped,rolloverNavigationAttempts:0};
      let draft=manual?"manual edit":limit?"":head.text,archiveCalls=0;
      const env={state,Date:{now:()=>10000},location:{pathname:path,assign:p=>{if(p!==destination)throw Error("wrong route");opened++;order.push("navigate");}},rolloverJournalKey:()=>"journal",
        storageReadKey:async()=>tx,storageGet:async key=>key===scope?{queue:[savedHead]}:{queue:occupied?[{}]:[]},validRolloverJournal:()=>true,planRollover:()=>!invalidPlan,
        findConversationLimitNotice:()=>limit?{}:null,getScopeKeyForLocation:()=>foreign?"conversation:other":scope,blockRollover:r=>{reason=r;return false;},
        compatibleRolloverDraft:target=>!target.queue.length,normalizeText:v=>String(v||"").trim(),getComposerText:()=>draft,
        sendExtensionMessage:async m=>{archiveCalls++;if(m.type!=="CQS_ROLLOVER_ARCHIVE_DRAFT"||m.id!==tx.id||!archiveAllowed)return {ok:false,reason:"target-draft-occupied"};occupied=false;return {ok:true};},
        ownsPreparedComposer:item=>draft===item.text,manualPasteBlocksComposer:()=>false,rolloverComposerHasAttachments:()=>attachments,
        getActiveDictationControl:()=>dictation,getTranscriptionIndicator:()=>false,rolloverSourceBusy:()=>busy,
        clearComposerIfMatches:()=>{draft="";cleared++;},captureQueueDiagnostic:()=>diagnostics++,
        rolloverProjectPath:()=>destination,storageWriteKey:async()=>{saved++;order.push("save");if(changedDuringSave)draft="manual edit";return !saveFail;},renderUi:()=>{}};
      const src=extract(content,"  async function navigateCleanRollover(","  async function recoverConversationRollover(");
      await new Function(...Object.keys(env),src+";return navigateCleanRollover;")(...Object.values(env))(tx);
      return {cleared,opened,diagnostics,draft,saved,reason,order,state,archiveCalls};
    };
    const clean=await fixture();
    check("verified timeout clears only owned pre-click draft and navigates same tab",clean.cleared===1&&clean.opened===1&&clean.diagnostics===1&&clean.draft===""&&clean.order.join(",")==="save,navigate"&&clean.state.rolloverId==="tx"&&clean.state.rolloverJournal.id==="tx");
    for(const opt of [{manual:true},{attachments:true},{changedSnapshot:true},{accepted:true},{dictation:true}]) {
      const result=await fixture(opt);
      check("unsafe source draft preserved: "+Object.keys(opt)[0],result.cleared===0&&result.opened===0&&result.draft!==""&&result.reason==="source-draft");
    }
    for(const opt of [{invalidPlan:true},{stopped:true},{occupied:true},{foreign:true},{priorNav:true}]) {
      const result=await fixture(opt);
      check("unsafe navigation blocked: "+Object.keys(opt)[0],result.opened===0&&(opt.occupied||result.cleared===0));
    }
    const isolated=await fixture({occupied:true,archiveAllowed:true,limit:true});
    check("occupied draft is archived before same-tab navigation",isolated.archiveCalls===1&&isolated.opened===1);
    const occupiedManual=await fixture({occupied:true,archiveAllowed:true,manual:true});
    check("manual source text prevents draft archival",occupiedManual.archiveCalls===0&&occupiedManual.opened===0);
    check("journal write failure prevents navigation",(await fixture({saveFail:true})).opened===0);
    check("manual edit during journal save prevents navigation",(await fixture({changedDuringSave:true})).opened===0);
    check("timeout can leave an active response in old conversation",(await fixture({busy:true})).opened===1);
    check("length limit navigates same tab",(await fixture({limit:true})).opened===1);
    check("length limit waits for genuine activity",(await fixture({limit:true,busy:true})).opened===0);
    const legacy=extract(bg,"  function openRolloverCleanTab(","  // Source remains the durable owner");
    const reject=new Function(legacy+";return openRolloverCleanTab;")();
    check("legacy background request cannot open tab",!(await reject({id:"tx",manual:true},{})).ok&&!legacy.includes("tabs.create")&&!bg.includes("api.tabs.create("));
    check("content rollover has no tab-open path",!content.includes("openCleanRolloverTab(")&&!content.includes('type:"CQS_ROLLOVER_CLEAN_TAB"'));
  }
  {
    // A reload on the project landing page commits the queue exactly once
    // to the existing tab's draft scope, then releases both scope locks.
    const scope="conversation:abcdefgh",targetScope="draft-tab:12",path="/g/g-p-test/project";
    const journal={id:"tx",scope,project:"g-p-test",sourcePath:"/g/g-p-test/c/abcdefgh",createdAt:1000};
    const fixture=async ({foreign=false,occupied=false,revoked=false,stopped=false,attachment=false,stopDuringAcquire=false,saveFail=false}={})=>{
      const source={scopeKey:scope,rolloverId:"tx",queue:[{id:"row",text:"next"}],pausedReason:"error"};
      const target={scopeKey:targetScope,queue:occupied?[{id:"other"}]:[]};
      const state={scopeKey:targetScope,rolloverJournal:journal,userStopped:stopped};
      let writes=[],acquired=[],released=[],applied=null,failed=false;
      const env={state,Date:{now:()=>2000},location:{pathname:foreign?"/g/g-p-other/project":path},
        firefoxApi:{storage:{local:{set:async v=>{if(saveFail)throw Error("disk");writes.push(v);}}}},chromeApi:null,
        validRolloverJournal:()=>true,isDraftScope:s=>s===targetScope,getScopeKeyForLocation:()=>targetScope,
        isVerifiedProjectDraft:p=>p===path,getComposerInput:()=>({}),normalizeText:v=>String(v||"").trim(),getComposerText:()=>"",
        hasBusyEvidence:()=>false,getConversationTurns:()=>[],rolloverComposerHasAttachments:()=>attachment,
        getActiveDictationControl:()=>false,getTranscriptionIndicator:()=>false,blockRollover:()=>false,
        sendLeaseMessage:async m=>{if(m.type.endsWith("ACQUIRE")){acquired.push(m.scopeKey);if(stopDuringAcquire)state.userStopped=true;return {ok:true,token:"lease",expiresAt:100000};}released.push(m.scopeKey);return {ok:true};},
        storageGet:async s=>s===scope?source:target,storageReadKey:async()=>revoked?null:journal,
        rolloverJournalKey:()=>"journal:12",getScopedStorageKey:s=>s,compatibleRolloverDraft:t=>!t.queue.length,
        planRollover:(s,id,d)=>({source:{...s,rolloverId:"",queue:[],rolloverTransfer:{id}},target:{scopeKey:d,queue:[{id:"rollover-tx",kind:"rollover",text:"Start"},...s.queue]}}),
        applySavedQueueState:v=>{applied=v;},resetResponseMonitor:()=>{},markManagerDirty:()=>{},renderUi:()=>{},storageFailure:()=>{failed=true;}};
      const fn=new Function(...Object.keys(env),extract(content,"  async function recoverConversationRollover(","  function rolloverDraftMatchesConversation(")+";return recoverConversationRollover;")(...Object.values(env));
      const first=await fn(targetScope),second=await fn(targetScope);
      return {first,second,writes,acquired,released,applied,failed};
    };
    const ok=await fixture();
    check("same-tab reload commits source target and journal atomically once",ok.first&&!ok.second&&ok.writes.length===1&&ok.writes[0]["journal:12"]===null&&ok.writes[0][scope].rolloverId===""&&ok.writes[0][targetScope].queue.length===2);
    check("same tab draft queue resumes with configured Start and original row",ok.applied.scopeKey===targetScope&&ok.applied.savedPath===path&&ok.applied.queue.map(x=>x.text).join("|")==="Start|next");
    check("both scope locks released",ok.acquired.join("|")===scope+"|"+targetScope&&ok.released.join("|")===ok.acquired.join("|"));
    for(const opt of [{foreign:true},{occupied:true},{revoked:true},{stopped:true},{attachment:true},{stopDuringAcquire:true},{saveFail:true}]){
      const result=await fixture(opt);
      check("no commit for unsafe destination: "+Object.keys(opt)[0],!result.first&&!result.second&&result.writes.length===0&&!result.applied&&result.acquired.length===result.released.length);
    }
  }
  {
    // connectionlimit.json: source stopped after tab creation, not commit.
    const scope="conversation:abcdefgh",path="/g/g-p-test/c/abcdefgh",origin="https://chatgpt.com",id="tx";
    const sourceKey="cqs_queue_sender_state_v5:"+encodeURIComponent(scope),localKey="cqs_rollover_tab_v1:1",destKey="cqs_rollover_tab_v1:2";
    const head={id:"row",status:"pending",text:"tiếp",repeatRemaining:"unlimited",waitStartedAt:1000};
    const source={scopeKey:scope,rolloverId:id,pausedReason:"error",failureCode:"response-timeout-rollover",newConversationMessage:"Start",autoStopEnabled:true,queue:[head]};
    const journal={id,scope,sourcePath:path,project:"g-p-test",createdAt:1801000,navigationIntent:true,cleanProjectRoute:true,cleanTabAttempted:true,
      binding:{scope,raw:"Start",autoStopEnabled:true,text:"Start"},timeoutRecovery:{id:head.id,scope,path,since:1000}};
    let now=1801000,leases={},writes=0,stored={[sourceKey]:source,[destKey]:journal};
    const sender={url:origin+path,tab:{id:1,url:origin+path},frameId:0};
    const env={Date:{now:()=>now},URL:class {constructor(u){this.pathname=String(u).slice(origin.length);}},
      withQueueLeaseMutation:fn=>fn(),senderTabId:s=>s.tab.id,trustedChatOrigin:u=>String(u).startsWith(origin+"/")?origin:"",
      api:{tabs:{get:async()=>({id:2})}},storageGet:async k=>stored[k],
      queueLeaseStorage:{get:async()=>({...stored}),set:async changes=>{writes++;Object.assign(stored,changes);}},
      readQueueLeaseState:async()=>({leases})};
    const helpers=extract(bg,"  function interruptedExecutionReceipt(","  function openRolloverCleanTab(");
    const bgSrc=extract(bg,"  const ROLLOVER_DESTINATION_GRACE_MS=","  function queueLeaseReply(");
    const recover=new Function(...Object.keys(env),helpers+bgSrc+";return recoverPendingRollover;")(...Object.values(env));
    const call=(s=sender,tx=id)=>recover({id:tx},s);
    check("new destination remains pending",(await call()).status==="pending"&&writes===0);
    now+=89999;check("full destination grace period",(await call()).status==="pending"&&writes===0);
    now++;leases[scope]={tabId:2};check("source lease protects atomic transfer",(await call()).status==="pending"&&writes===0);leases={};
    leases["draft-tab:2"]={tabId:2};check("destination lease protects transfer",(await call()).status==="pending"&&writes===0);leases={};
    const other=origin+"/g/g-p-other/c/abcdefgh";
    check("wrong route rejected",!(await call({...sender,url:other,tab:{...sender.tab,url:other}})).ok&&writes===0);
    check("wrong transaction rejected",!(await call(sender,"foreign")).ok&&writes===0);
    stored[localKey]={...journal};check("duplicate journal conflict fails closed",!(await call()).ok&&writes===0);delete stored[localKey];
    const reclaimed=await call();
    check("stalled destination journal moves atomically back",(reclaimed.status==="reclaimed")&&stored[destKey]===null&&stored[localKey].id===id&&!stored[localKey].cleanTabAttempted&&writes===1);
    check("recovery never mutates queue or repeats",stored[sourceKey]===source&&source.queue[0]===head&&head.repeatRemaining==="unlimited");
    check("local journal recovery idempotent",(await call()).status==="reclaimed"&&writes===1);
    stored={[sourceKey]:{...source,rolloverId:"",rolloverTransfer:{id}}};
    check("committed destination never replays",(await call()).status==="committed"&&writes===1);
    stored={[sourceKey]:source};leases[scope]={tabId:1};
    check("missing journal cannot be recreated under live lease",(await call()).status==="pending"&&writes===1);leases={};
    check("crash gap recovers expired journal",(await call()).status==="reclaimed"&&stored[localKey].timeoutRecovery.since===1000&&writes===2);
    stored={[sourceKey]:{...source,pausedReason:"stopped"}};
    check("manual Stop suppresses recovery",!(await call()).ok&&writes===2);
    stored={[sourceKey]:{...source,pausedReason:"condition-met"}};
    check("Auto Stop suppresses recovery",!(await call()).ok&&writes===2);
    stored={[sourceKey]:{...source,failureCode:"queue-error"}};
    check("unrelated failure cannot create journal",!(await call()).ok&&writes===2);
    stored={[sourceKey]:{...source,failureCode:"conversation-length-limit",queue:[{...head,waitStartedAt:0}]}};
    check("durable length-limit failure restores journal",(await call()).status==="reclaimed"&&!stored[localKey].timeoutRecovery&&writes===3);
    const state={scopeKey:scope,rolloverId:id,pausedReason:"error",queue:[head],rolloverJournal:null};
    let response={ok:true,tabId:2},calls=0,dirty=0;
    const ce={state,Date:{now:()=>now},location:{pathname:path},isConversationScope:s=>s.startsWith("conversation:"),getScopeKeyForLocation:()=>scope,
      sendExtensionMessage:async()=>{calls++;return response;},showToast:()=>{},blockRollover:()=>false,renderUi:()=>{},markManagerDirty:()=>dirty++,
      validRolloverJournal:j=>j?.id===id,storageGet:async()=>({...source,rolloverId:"",rolloverTransfer:{id},queue:[]}),applySavedQueueState:v=>Object.assign(state,v)};
    const sourceSrc=extract(content,"  let sourceRolloverProbeAt=0;","  async function checkRolloverRecovery(");
    const cf=new Function(...Object.keys(ce),sourceSrc+";return {recoverPendingSourceRollover};")(...Object.values(ce));
    response={ok:true,status:"pending"};
    check("legacy source polls without sending or faking Stop",await cf.recoverPendingSourceRollover()&&state.rolloverId===id&&!state.userStopped&&calls===1);
    check("source probe rate limited",!await cf.recoverPendingSourceRollover()&&calls===1);
    now+=15000;response={ok:true,status:"reclaimed",journal:{...journal,cleanTabAttempted:false}};
    check("reclaimed journal restores navigation",await cf.recoverPendingSourceRollover()&&state.rolloverJournal.id===id&&state.rolloverNavigationAttempts===0);
    state.rolloverJournal=null;now+=15000;response={ok:true,status:"committed"};
    check("source syncs commit without another chat",await cf.recoverPendingSourceRollover()&&!state.rolloverId&&state.rolloverTransfer.id===id&&state.queue.length===0&&dirty===1);
    check("revoked destination checked before recovery",content.includes("liveJournal?.id!==observedJournal.id"));
  }
  {
    // nc.json: a previously committed transfer does not own a later
    // submission in the same source. A terminal native alert rejected it.
    const scope="conversation:abcdefgh",path="/g/g-p-test/c/abcdefgh",target="draft-tab:12",now=2000000;
    const src=extract(content,"  function archivedRolloverAttempt(","  function interruptedExecutionSourceVerified(")
      +extract(content,"  function hasUntransferredRolloverWork(","  // Identical handoff-only draft settings");
    const bsrc=extract(bg,"  function archivedRolloverAttempt(","  function openRolloverCleanTab(");
    const env={Date:{now:()=>now},normalizeRepeatRemaining:v=>v==="unlimited"?v:Number(v)||1,composeRolloverMessage:v=>v.newConversationMessage||"",rolloverBindingMatches:()=>true};
    const f=new Function(...Object.keys(env),src+";return {archivedRolloverAttempt,lengthReplayReceipt,lengthReplayMatches,rolloverSourceHandoffAllowed,hasUntransferredRolloverWork,planRollover,timeoutRolloverReceipt};")(...Object.values(env));
    const validator=new Function("Date",bsrc+";return {lengthReplayMatches,rolloverSourceHandoffAllowed,archivedRolloverAttempt,timeoutRolloverReceipt};")(env.Date);
    const sent={scopeKey:scope,path,acceptedUserKey:"user:id:new:4:abcd",submittedAt:1000};
    const head={id:"row",text:"tiếp",status:"uncertain",submission:sent,repeatRemaining:1};
    const saved={scopeKey:scope,rolloverId:"new-tx",pausedReason:"error",failureCode:"conversation-length-limit",newConversationMessage:"Start",queue:[head],rolloverTransfer:{id:"old-tx",sourceScope:scope,at:500}};
    check("new attempt not archived by old transfer",!f.archivedRolloverAttempt(saved,head)&&f.hasUntransferredRolloverWork(saved)&&!validator.archivedRolloverAttempt(saved,head));
    const proof=f.lengthReplayReceipt(saved,scope,path),journal={id:"new-tx",scope,sourcePath:path,lengthRecovery:proof};
    check("exact new acceptance proves native length replay binding",proof.userKey===sent.acceptedUserKey&&f.lengthReplayMatches(saved,journal)&&validator.lengthReplayMatches(saved,journal));
    const plan=f.planRollover(saved,"new-tx",target,journal);
    check("single unfinished command survives length rollover after Start",plan.target.queue.map(x=>x.text).join("|")==="Start|tiếp"&&plan.target.queue[1].repeatRemaining===1&&plan.target.queue[1].submission===null&&plan.target.queue[1].waitStartedAt===0);
    check("previous attempt archived and never eligible again",plan.source.queue.length===1&&plan.source.queue[0].submission===sent&&plan.source.rolloverTransfer.id==="new-tx"&&!f.hasUntransferredRolloverWork(plan.source)&&!f.lengthReplayReceipt(plan.source,scope,path));
    for(const repeats of [2,"unlimited"]) {
      const value={...saved,queue:[{...head,repeatRemaining:repeats}]};
      check("unfinished repetition retained: "+repeats,f.planRollover(value,"new-tx",target,journal).target.queue[1].repeatRemaining===repeats);
    }
    for(const value of [{...saved,rolloverTransfer:{id:"old",at:1000}},{...saved,rolloverTransfer:{id:"legacy"}},{...saved,userStopped:true},{...saved,pausedReason:"condition-met"},{...saved,queue:[{...head,submission:{...sent,acceptedUserKey:""}}]},{...saved,queue:[{...head,submission:{...sent,path:"/c/foreign"}}]}]){
      check("unsafe replay rejected",!f.lengthReplayReceipt(value,scope,path)&&!validator.lengthReplayMatches(value,journal));
    }
    check("stale journal cannot replay a newer attempt",!f.lengthReplayMatches({...saved,queue:[{...head,submission:{...sent,submittedAt:1001}}]},journal));
    check("foreign failure cannot authorize length replay",!validator.lengthReplayMatches({...saved,failureCode:"queue-error"},journal));
    check("hard timeout applies to newer attempt despite old transfer",Boolean(f.timeoutRolloverReceipt(saved,scope,path,now))&&Boolean(validator.timeoutRolloverReceipt(saved,scope,path,now)));
    check("archived old attempt cannot trigger hard timeout",!f.timeoutRolloverReceipt(plan.source,scope,path,now+1800000));
    const pending={...saved,queue:[{...head,status:"pending",submission:null,waitStartedAt:1000}]};
    check("new unsent work also gets hard timeout after prior transfer",Boolean(f.timeoutRolloverReceipt(pending,scope,path,now)));
    check("native length replay requires exact latest user and no assistant",content.includes('getLatestConversationRole()==="user" && !getLatestAssistantTurn()')&&content.includes("acceptedSubmissionKey(state.queue[0])===proof.userKey"));
    check("length proof persists through crash gap",content.includes("rolloverLengthRecovery=lengthRecovery?{transactionId:id,proof:lengthRecovery}:null")&&bg.includes("source.rolloverLengthRecovery?.transactionId===message.id"));
  }
  {
    // time2.json: old timeout staged a resend that then paused before-send.
    // timeout.json: Stop still visible; no terminal DOM state required.
    const src=extract(content,"  function archivedRolloverAttempt(","  function interruptedExecutionSourceVerified(")
      +extract(content,"  function hasUntransferredRolloverWork(","  // Identical handoff-only draft settings");
    const bsrc=extract(bg,"  function archivedRolloverAttempt(","  function openRolloverCleanTab(");
    const scope="conversation:abcdefgh",path="/g/g-p-test/c/abcdefgh",target="draft-tab:12",now=1801000;
    const env={Date:{now:()=>now},normalizeRepeatRemaining:v=>v==="unlimited"?v:Number(v)||1,composeRolloverMessage:v=>v.newConversationMessage||"",rolloverBindingMatches:()=>true};
    const f=new Function(...Object.keys(env),src+";return {timeoutRolloverReceipt,timeoutJournalMatches,rolloverSourceHandoffAllowed,planRollover,hasUntransferredRolloverWork};")(...Object.values(env));
    const validator=new Function("Date",bsrc+";return timeoutJournalMatches;")(env.Date);
    const receipt={scopeKey:scope,path,acceptedUserKey:"user:id:accepted:4:abcd",submittedAt:1000};
    const head={id:"head",text:"tiếp tục",status:"awaiting-response",submission:receipt,repeatRemaining:1};
    const later={id:"later",text:"next",status:"pending",repeatRemaining:3};
    const saved={scopeKey:scope,rolloverId:"t",pausedReason:"error",newConversationMessage:"Start",autoStopEnabled:true,queue:[head,later]};
    const proof=f.timeoutRolloverReceipt(saved,scope,path,now);
    const journal={id:"t",scope,sourcePath:path,timeoutRecovery:proof,binding:{text:"Start"}};
    check("30-minute timeout uses persisted timestamp at exact boundary",!f.timeoutRolloverReceipt(saved,scope,path,now-1)&&proof.since===1000);
    check("timeout proof does not depend on completed response or native Stop",f.timeoutJournalMatches(saved,journal)&&validator(saved,journal));
    check("foreign scope/path/head or premature journal rejected",!validator(saved,{...journal,sourcePath:"/c/foreignxx"})&&!validator(saved,{...journal,timeoutRecovery:{...proof,id:"other"}})&&!validator({...saved,queue:[{...head,submission:{...receipt,submittedAt:1001}},later]},journal));
    const p=f.planRollover(saved,"t",target,journal);
    check("single unfinished repetition is replayed in new chat after Start",p.target.queue.map(x=>x.text).join("|")==="Start|tiếp tục|next"&&p.target.queue[1].repeatRemaining===1&&p.target.queue[2].repeatRemaining===3);
    check("old accepted receipt archived uncertain, not counted complete",p.source.queue.length===1&&p.source.queue[0].submission===receipt&&p.source.queue[0].status==="uncertain"&&!f.hasUntransferredRolloverWork(p.source));
    check("timeout resets destination deadline and submission",p.target.queue.every(row=>row.waitStartedAt===0&&row.submission===null&&row.status==="pending")&&p.target.pausedReason==="");
    const unlimited={...saved,queue:[{...head,repeatRemaining:"unlimited"},later]};
    check("Unlimited survives timeout replay",f.planRollover(unlimited,"t",target,journal).target.queue[1].repeatRemaining==="unlimited");
    const retry={...saved,queue:[{...head,status:"pending",submission:null,responseRetry:{previousSubmission:receipt,reason:"timeout"}},later]};
    check("legacy staged resend retains original expired timestamp",f.timeoutRolloverReceipt(retry,scope,path,now).since===1000&&validator(retry,journal));
    check("legacy resend metadata cleared while original command is replayed",f.planRollover(retry,"t",target,journal).target.queue[1].responseRetry===null);
    const before={...saved,queue:[{...head,status:"waiting",submission:null,waitStartedAt:1000},later]};
    check("unsent wait has same hard timeout with no accepted receipt",f.timeoutJournalMatches(before,journal)&&f.planRollover(before,"t",target,journal).source.queue.length===0);
    const prepared={...saved,queue:[{...head,status:"prepared",submission:{...receipt,acceptedUserKey:"",prepared:true},waitStartedAt:1000},later]};
    const preparedPlan=f.planRollover(prepared,"t",target,journal);
    check("pre-click timestamp does not create false uncertain source receipt",preparedPlan.source.queue.length===0&&preparedPlan.source.rolloverTransfer.retainedCount===0&&preparedPlan.target.queue[1].text==="tiếp tục");
    const preparedRetry={...prepared,queue:[{...prepared.queue[0],responseRetry:{previousSubmission:receipt}},later]};
    check("prepared retry retains actual previous accepted receipt",f.planRollover(preparedRetry,"t",target,journal).source.queue[0].submission===receipt);
    const stream={...saved,queue:[{...head,text:"bị lỗi, hãy thử lại",waitStartedAt:1000,submission:{...receipt,submittedAt:now-1000},
      streamRecovery:{beforeSend:true,originalText:"tiếp tục",originalSubmission:null}},later]};
    check("stream recovery sent later cannot extend original unsent deadline",f.timeoutJournalMatches(stream,journal)&&validator(stream,journal));
    check("timeout replays original command rather than recovery text",f.planRollover(stream,"t",target,journal).target.queue[1].text==="tiếp tục");
    const repeats=new Function("normalizeRepeatRemaining",extract(content,"  function consumeCompletedRepeat(","  function serializeQueueState(")+";return consumeCompletedRepeat;")(env.normalizeRepeatRemaining);
    const rows=[{...stream.queue[0]}];repeats(rows,head.id);
    check("successful before-send recovery preserves original waiting clock",rows[0].waitStartedAt===1000&&rows[0].text==="tiếp tục"&&rows[0].repeatRemaining===1);
    const checkRecovery=extract(content,"  async function checkRolloverRecovery(","  function rolloverDraftReady(");
    check("expired timeout takes priority over handoff text review",checkRecovery.indexOf("await retryTimeoutRollover();return;")<checkRecovery.indexOf('state.lastFailureCode==="handoff-text-mismatch"'));
    const migrated={...saved,queue:[{...head,submission:{...receipt,scopeKey:"draft-tab:12",path:"/g/g-p-test/project"}},later]};
    check("first prompt migrated draft receipt still expires",f.timeoutJournalMatches(migrated,journal)&&validator(migrated,journal));
    const foreign={...migrated,queue:[{...migrated.queue[0],submission:{...migrated.queue[0].submission,path:"/g/g-p-other/project"}},later]};
    check("cross-project draft receipt rejected",!f.timeoutJournalMatches(foreign,journal));
    const empty={...saved,newConversationMessage:""};
    check("no configured Start still retries ordinary prompt",f.planRollover(empty,"t",target,{...journal,binding:{text:""}}).target.queue[0].text==="tiếp tục");
    const bootstrap={...saved,queue:[{...head,kind:"rollover",bootstrapPhase:"execute",text:"hãy thực hiện"},later]};
    check("timed-out bootstrap restarts configured Start before remaining work",f.planRollover(bootstrap,"t",target,journal).target.queue.map(x=>x.text).join("|")==="Start|next");
    check("manual Stop, Auto Stop, future schedule and transferred source block timeout",[{...saved,userStopped:true},{...saved,pausedReason:"condition-met"},{...saved,pausedReason:"stopped"},{...saved,queueStartAt:now+1},{...saved,rolloverTransfer:{id:"old"}}].every(v=>!f.timeoutRolloverReceipt(v,scope,path,now)));
    const wait=extract(content,"  async function waitUntilReadyBeforeSend(","  // A prepared draft is owned");
    const response=extract(content,"  async function waitForResponseFinished(","  async function sendScheduledText(");
    check("both before-send and after-send enforce hard deadline",wait.includes("throwIfQueueHardTimeout();")&&response.includes("throwIfQueueHardTimeout();"));
    check("expired response never calls same-chat resend or Stop handler",!response.includes("await handleResponseDeadline(")&&!response.includes("await stageResponseResend("));
    check("timeout journal uses same-tab route without native busy gate",content.includes("if(!journal.timeoutRecovery && rolloverSourceBusy(notice))")&&content.includes("location.assign(destination)")&&!bg.includes("api.tabs.create("));
    check("paused expired watchdog retries use same rollover transaction",content.includes("await retryTimeoutRollover();return;")&&content.includes("prepareConversationRollover(scope,true)"));
    const serialized=new Function("state","location","safeFailureCode","normalizeRepeatRemaining",extract(content,"  function serializeQueueState(","  function storageSet(")+";return serializeQueueState;")({}, {pathname:path},v=>v||"",env.normalizeRepeatRemaining)(before,scope);
    const restored={};
    new Function("state","uid","safeFailureCode","normalizeRepeatRemaining",extract(content,"  function applySavedQueueState(","  async function refreshQueueLimit(")+";return applySavedQueueState;")(restored,()=>"id",v=>v||"",env.normalizeRepeatRemaining)(JSON.parse(JSON.stringify(serialized)));
    check("before-send timeout survives reload",restored.queue[0].waitStartedAt===1000&&restored.queue[0].status==="pending");
  }
  {
    // 01q.json: native history mounted, newer turns below, valid lease.
    const source=extract(content,"  function getConversationTailGap(","  function isTerminalWorkElement(");
    const scope="conversation:abcdefgh",path="/g/g-p-test/c/abcdefgh";
    const receipt={acceptedUserKey:"user:id:accepted:4:abcd",scopeKey:scope,path};
    const head={id:"head",status:"awaiting-response",submission:receipt,repeatRemaining:"unlimited"};
    const state={initialized:true,queue:[head],scopeKey:scope,running:true,activeRunScope:scope,leaseScope:scope,leaseToken:"lease",leaseExpiresAt:1000000,responseMonitor:{initialized:true,lastUserKey:"new",lastAssistantKey:"new-assistant"}};
    let gapPresent=true,activeScope=scope,attached=false,draft="",owned=false,work=false,startPending=false,recoverable=false,visible=true,ownedUi=false,rootPresent=true;
    let scrolls=0,top=20;
    const host={isConnected:true,scrollHeight:2000,clientHeight:500,get scrollTop(){return top;},set scrollTop(v){top=v;scrolls++;}};
    const root={};
    const gap={isConnected:true,parentElement:host,scrollHeight:1500,clientHeight:1500,closest:s=>s.includes("data-mcp-app-scroll-host")?host:rootPresent?root:null};
    let latest={closest:s=>gapPresent?gap:null,key:"old"};
    const assistant={closest:s=>gapPresent?gap:null,key:"old-assistant"};
    let focused=false,now=1000,reloads=0,writes=0,busy=false,saveOk=true,apiOk=true,hardExpired=false;
    const document={visibilityState:"hidden",hasFocus:()=>focused,readyState:"complete",querySelectorAll:()=>[]};
    const fingerprint=new Function(extract(content,"  function contentFingerprint(","  function getTurnIdentity(")+";return contentFingerprint;")();
    head.text="tiếp";receipt.acceptedUserKey="user:id:accepted:"+fingerprint(head.text);
    const userMessage={id:"accepted",author:{role:"user"},content:{content_type:"text",parts:[head.text]}};
    const finalMessage={id:"answer",author:{role:"assistant"},status:"finished_successfully",end_turn:true,channel:"final",recipient:"all"};
    let messages=[userMessage,finalMessage];
    const api={readConversation:async()=>({ok:apiOk,conversationId:"abcdefgh",conversationData:messages}),activeMessages:v=>v};
    const env={state,timeoutRolloverReceipt:()=>hardExpired,document,Date:{now:()=>now},navigator:{onLine:true},location:{pathname:path,reload:()=>reloads++},window:{getComputedStyle:()=>({overflowY:"visible"}),__CQS_CONVERSATION_API__:api},getLatestUserTurn:()=>latest,getLatestAssistantTurn:()=>assistant,
      isVisible:()=>visible,isCqsUi:()=>ownedUi,getTurnIdentity:n=>n?.key||"",isConversationScope:s=>s.startsWith("conversation:"),getScopeKeyForLocation:()=>activeScope,queueStartPending:()=>startPending,
      manualPasteBlocksComposer:()=>attached,isWorkComposer:()=>work,getComposerInput:()=>({}),normalizeText:v=>String(v||"").trim(),getComposerText:()=>draft,ownsPreparedComposer:()=>owned,acceptedResponseRetryCandidate:()=>recoverable,
      contentFingerprint:fingerprint,acceptedCompletionRoute:()=>true,responseRetryIdle:()=>!busy,findConversationLimitNotice:()=>null,findErrorRetryButton:()=>null,
      storageSet:async()=>{writes++;return saveOk;},captureQueueDiagnostic:()=>{}};
    const f=new Function(...Object.keys(env),source+";return {getConversationTailGap,getQueueTailScrollHost,recoverQueueTailView,isConversationViewCurrent,tailRecoveryTerminalProof,maybeReloadStaleQueueTail};")(...Object.values(env));
    check("virtualized older mounted history is not a current view",f.getConversationTailGap()===gap&&!f.isConversationViewCurrent());
    latest.key="new";check("even matching mounted user cannot certify a known tail gap",!f.isConversationViewCurrent());latest.key="old";
    check("background recovery scrolls native host without focus",f.recoverQueueTailView(1000)&&top===1500&&scrolls===1);
    check("background recovery rate limited",!f.recoverQueueTailView(2000)&&scrolls===1);
    check("stale old bottom nudges virtualizer within host",f.recoverQueueTailView(4000)&&top===1436);
    check("nudge returns to bottom",f.recoverQueueTailView(7000)&&top===1500);
    gapPresent=false;latest.key="new";check("tail remounted allows exact monitor identity",!f.recoverQueueTailView(10000)&&f.isConversationViewCurrent());
    gapPresent=true;latest.key="old";document.visibilityState="visible";focused=true;
    check("foreground scrollback not disturbed before accepted wait",!f.recoverQueueTailView(13000));
    focused=false;check("visible unfocused recovery scrolls without focus",f.recoverQueueTailView(13000));
    focused=true;state.queueWaitPhase="after-send";state.queueWaitReason="conversation-view-not-current";state.queueWaitSince=1000;
    check("focused gap waits at least 15 seconds",!f.recoverQueueTailView(15999));
    check("focused stuck accepted response recovers after 15 seconds",f.recoverQueueTailView(16000));
    check("persistent gap receives a deeper nudge",f.recoverQueueTailView(19000)&&f.recoverQueueTailView(22000)&&top===1100);
    focused=false;document.visibilityState="hidden";
    activeScope="conversation:foreign";check("foreign route not scrolled",!f.recoverQueueTailView(13000));activeScope=scope;
    state.userStopped=true;check("manual Stop prevents recovery",!f.recoverQueueTailView(13000));state.userStopped=false;
    state.leaseExpiresAt=100;check("expired active lease prevents recovery",!f.recoverQueueTailView(13000));state.leaseExpiresAt=1000000;
    attached=true;check("attachment blocks background recovery",!f.recoverQueueTailView(13000));attached=false;
    draft="manual";check("unowned draft not disturbed",!f.recoverQueueTailView(13000));draft="";
    work=true;check("Work mode is not scrolled automatically",!f.recoverQueueTailView(13000));work=false;
    rootPresent=false;check("unrelated DOM marker ignored",!f.recoverQueueTailView(13000));rootPresent=true;
    ownedUi=true;check("extension DOM marker ignored",!f.recoverQueueTailView(13000));ownedUi=false;
    visible=false;check("hidden element is not a live transcript",!f.recoverQueueTailView(13000));visible=true;
    state.running=false;state.pausedReason="error";recoverable=true;
    check("paused accepted watchdog recovery scrolls without active run",f.recoverQueueTailView(25000));
    check("recovery preserves accepted receipt and unlimited repetitions",head.submission===receipt&&head.repeatRemaining==="unlimited"&&state.queue[0]===head);
    recoverable=false;state.pausedReason="condition-met";check("Auto Stop prevents paused recovery",!f.recoverQueueTailView(28000));
    check("exact terminal API response proves accepted identity",f.tailRecoveryTerminalProof(messages,receipt,head.text));
    check("virtual raw message ID fingerprint also proves exact identity",f.tailRecoveryTerminalProof(messages,{acceptedUserKey:"user:virtual:"+fingerprint(userMessage.id)+":"+fingerprint(head.text)},head.text));
    check("identical repeated text with another user ID cannot prove acceptance",!f.tailRecoveryTerminalProof([{...userMessage,id:"other"},finalMessage],receipt,head.text));
    check("nonterminal and hidden answers cannot authorize reload",!f.tailRecoveryTerminalProof([userMessage,{...finalMessage,end_turn:false}],receipt,head.text)&&!f.tailRecoveryTerminalProof([userMessage,{...finalMessage,metadata:{is_hidden:true}}],receipt,head.text));
    check("intermediate final before another API message is insufficient",!f.tailRecoveryTerminalProof([...messages,{author:{role:"tool"}}],receipt,head.text));
    state.running=true;state.pausedReason="";state.queueWaitSince=30000;now=30000;
    f.recoverQueueTailView(now);now=149999;check("reload requires continuous 120 second gap",!await f.maybeReloadStaleQueueTail(receipt)&&writes===0);
    now=150000;busy=true;check("active generation prevents tail reload",!await f.maybeReloadStaleQueueTail(receipt)&&writes===0);busy=false;
    apiOk=false;check("unavailable API preserves queue without reload",!await f.maybeReloadStaleQueueTail(receipt)&&writes===0&&reloads===0);
    apiOk=true;now=210000;hardExpired=true;
    check("expired tail recovery never reloads old chat",!await f.maybeReloadStaleQueueTail(receipt)&&writes===0&&reloads===0);
    hardExpired=false;check("terminal API proof permits one persisted same-route reload",await f.maybeReloadStaleQueueTail(receipt)&&writes===1&&reloads===1&&receipt.tailRecoveryReloadAt===now);
    now=270000;check("same accepted attempt cannot reload again",!await f.maybeReloadStaleQueueTail(receipt)&&writes===1&&reloads===1);
    check("reload leaves exact receipt and unlimited repetitions intact",head.submission===receipt&&head.repeatRemaining==="unlimited"&&state.queue[0]===head);
    check("tail reload budget is serialized",content.includes("tailRecoveryReloadAt: Number(submission.tailRecoveryReloadAt) || 0"));
    check("background recovery has its own interval",content.includes("setInterval(recoverQueueTailView, 1500)"));
    check("monitor preserves current identity while gap remains",extract(content,"  function responseMonitorTick(","  const ERROR_RETRY_LABEL").includes("if(getConversationTailGap()) return;"));
  }
  {
    // stucj.json (0.9.86): previous response finished, native state
    // regressed to in_progress, unsent head waiting with valid lease.
    const src=extract(content,"  let beforeSendRecovery=null;","  async function waitUntilReadyBeforeSend(");
    const fingerprint=new Function(extract(content,"  function contentFingerprint(","  function getTurnIdentity(")+";return contentFingerprint;")();
    const scope="conversation:abcdefgh",path="/c/abcdefgh";
    const head={id:"next",status:"waiting",repeatRemaining:"unlimited",text:"tiếp",submission:null};
    const state={initialized:true,queue:[head],scopeKey:scope,activeRunScope:scope,leaseScope:scope,leaseToken:"lease",leaseExpiresAt:9999999,running:true,queueWaitPhase:"before-send",queueWaitReason:"completion-control-missing",queueWaitSince:1000};
    let now=60999,busy=false,draft="",route=scope,reason="completion-control-missing",nativeState="in_progress",current=true,gap=false,dialog=false,work=false,apiOk=true,foreign=false,writes=0,reloads=0,probes=0,leaseChecks=0,saveOk=true,changedDuringProbe=false,changedDuringSave=false;
    const owner={getAttribute:()=>nativeState};
    const user={closest:()=>owner,getAttribute:a=>a==="data-chatgpt-search-message-ids"?'["native-user"]':null};
    const assistant={closest:()=>owner,matches:()=>true};
    const userMessage={id:"native-user",author:{role:"user"}},final={id:"native-answer",author:{role:"assistant"},end_turn:true,status:"finished_successfully",channel:"final",recipient:"all"};
    let messages=[userMessage,final],key="user:virtual:"+fingerprint("opaque-native-key")+":"+fingerprint("old prompt"),sig="final-signature";
    let hardExpired=false,preparedRoute=true;
    const env={state,preparedViewMatches:()=>preparedRoute,ownsPreparedComposer:item=>preparedRoute&&draft===item.text,timeoutRolloverReceipt:()=>hardExpired,Date:{now:()=>now},location:{pathname:path,reload:()=>reloads++},navigator:{onLine:true},
      document:{readyState:"complete",querySelectorAll:()=>dialog?[{}]:[]},window:{__CQS_CONVERSATION_API__:{readConversation:async()=>{probes++;if(changedDuringProbe)draft="manual";return {ok:apiOk,conversationId:foreign?"foreign":"abcdefgh",conversationData:messages};},activeMessages:v=>v}},
      queueStartPending:()=>false,isConversationScope:s=>s.startsWith("conversation:"),getScopeKeyForLocation:()=>route,
      isConversationViewCurrent:()=>current,getConversationTailGap:()=>gap,getLatestConversationRole:()=>"assistant",
      responseRetryIdle:()=>!busy&&!work,normalizeText:v=>String(v||"").trim(),getComposerText:()=>draft,
      findConversationLimitNotice:()=>null,findErrorRetryButton:()=>null,getConversationWaitReason:()=>reason,
      isVisible:()=>true,isCqsUi:()=>false,getLatestUserTurn:()=>user,getLatestAssistantTurn:()=>assistant,
      getModernTurnEvidence:()=>({current:true,complete:nativeState==="complete"}),getTurnIdentity:()=>key,getLastAssistantSignature:()=>sig,contentFingerprint:fingerprint,
      ensureQueueLeaseBeforeSend:async()=>{leaseChecks++;},
      storageSet:async()=>{writes++;if(changedDuringSave)draft="manual";return saveOk;},captureQueueDiagnostic:()=>{}};
    const f=new Function(...Object.keys(env),src+";return {beforeSendRecoveryEvidence,beforeSendTerminalProof,maybeRecoverBeforeSendCompletion};")(...Object.values(env));
    check("before-send recovery waits 60 seconds",!await f.maybeRecoverBeforeSendCompletion()&&probes===0);
    now=61000;hardExpired=true;
    check("expired before-send recovery cannot reload the old chat",!await f.maybeRecoverBeforeSendCompletion()&&probes===0);
    hardExpired=false;
    check("stale native completion requires current exact user identity",f.beforeSendTerminalProof(messages,user,key)==="native-user");
    check("raw and virtual identity matching works without rendered text",f.beforeSendTerminalProof(messages,{}, "user:id:native-user:4:abcd")==="native-user"&&f.beforeSendTerminalProof(messages,{}, "user:virtual:"+fingerprint("native-user")+":4:abcd")==="native-user");
    check("unrelated latest user cannot authorize reload",!f.beforeSendTerminalProof([{...userMessage,id:"other"},final],user,key));
    check("nonterminal API response cannot authorize reload",!f.beforeSendTerminalProof([userMessage,{...final,end_turn:false}],user,key)&&!f.beforeSendTerminalProof([userMessage,{...final,status:"in_progress"}],user,key)&&!f.beforeSendTerminalProof([...messages,{author:{role:"tool"}}],user,key));
    busy=true;check("active generation blocks before-send reload",!await f.maybeRecoverBeforeSendCompletion()&&probes===0);busy=false;
    work=true;check("Work activity blocks before-send reload",!await f.maybeRecoverBeforeSendCompletion()&&probes===0);work=false;
    draft="manual";check("unsent manual draft blocks before-send reload",!await f.maybeRecoverBeforeSendCompletion()&&probes===0);draft="";
    dialog=true;check("dialog blocks before-send reload",!await f.maybeRecoverBeforeSendCompletion()&&probes===0);dialog=false;
    state.leaseExpiresAt=now;check("expired lease blocks before-send reload",!await f.maybeRecoverBeforeSendCompletion()&&probes===0);state.leaseExpiresAt=9999999;
    state.userStopped=true;check("Stop blocks before-send reload",!await f.maybeRecoverBeforeSendCompletion()&&probes===0);state.userStopped=false;
    state.pausedReason="condition-met";check("Auto Stop blocks before-send reload",!await f.maybeRecoverBeforeSendCompletion()&&probes===0);state.pausedReason="";
    route="conversation:foreign";check("route mismatch blocks before-send reload",!await f.maybeRecoverBeforeSendCompletion()&&probes===0);route=scope;
    gap=true;check("tail gaps remain handled by separate recovery",!await f.maybeRecoverBeforeSendCompletion()&&probes===0);gap=false;
    nativeState="complete";check("native recovery itself needs no reload",!await f.maybeRecoverBeforeSendCompletion()&&probes===0);nativeState="in_progress";
    head.submission={acceptedUserKey:"previous"};check("accepted receipt cannot enter before-send recovery",!await f.maybeRecoverBeforeSendCompletion()&&probes===0);head.submission=null;
    apiOk=false;check("API failure does not release send gate",!await f.maybeRecoverBeforeSendCompletion()&&probes===1&&writes===0);
    apiOk=true;now+=1000;check("API verification is rate limited",!await f.maybeRecoverBeforeSendCompletion()&&probes===1);
    now+=60000;foreign=true;check("foreign API branch rejected",!await f.maybeRecoverBeforeSendCompletion()&&writes===0);foreign=false;
    now+=60000;changedDuringProbe=true;check("draft appearing during API probe prevents reload",!await f.maybeRecoverBeforeSendCompletion()&&writes===0);changedDuringProbe=false;draft="";
    now+=60000;changedDuringSave=true;check("draft appearing during durable save prevents reload",!await f.maybeRecoverBeforeSendCompletion()&&writes===1&&reloads===0);changedDuringSave=false;draft="";delete head.beforeSendReloadKey;
    now+=60000;saveOk=false;check("failed durable save prevents reload",!await f.maybeRecoverBeforeSendCompletion()&&writes===2&&reloads===0);saveOk=true;delete head.beforeSendReloadKey;
    now+=60000;check("verified terminal stale DOM reloads only after leased save",await f.maybeRecoverBeforeSendCompletion()&&writes===3&&reloads===1&&leaseChecks===3&&Boolean(head.beforeSendReloadKey));
    now+=60000;check("same native user gets only one reload per queued head",!await f.maybeRecoverBeforeSendCompletion()&&writes===3&&reloads===1);
    check("unsent head and Unlimited preserved",head.status==="waiting"&&head.submission===null&&head.repeatRemaining==="unlimited"&&state.queue[0]===head);
    const serialized=new Function("state","location","safeFailureCode","normalizeRepeatRemaining",extract(content,"  function serializeQueueState(","  function storageSet(")+";return serializeQueueState;")({}, {pathname:path},v=>v||"",v=>v)(state,scope);
    const restored={};
    new Function("state","uid","safeFailureCode","normalizeRepeatRemaining",extract(content,"  function applySavedQueueState(","  async function refreshQueueLimit(")+";return applySavedQueueState;")(restored,()=>"id",v=>v||"",v=>v)(JSON.parse(JSON.stringify(serialized)));
    check("before-send reload budget survives reload without consuming repetition",restored.queue[0].beforeSendReloadKey===head.beforeSendReloadKey&&restored.queue[0].status==="pending"&&restored.queue[0].repeatRemaining==="unlimited");
    check("recovery is wired to regular pre-send wait, not a readiness bypass",content.includes("void maybeRecoverBeforeSendCompletion();")&&content.includes("if (!reason) {"));
    // e1.json: final response regressed only after the extension filled
    // the editor; exact pre-click draft remains durable and unsent.
    head.status="prepared";head.submission={prepared:true,submittedAt:now-1000};draft=head.text;delete head.beforeSendReloadKey;
    now+=60000;const initialProbes=probes,initialReloads=reloads;
    check("prepared draft participates in terminal API recovery",Boolean(f.beforeSendRecoveryEvidence(now)));
    preparedRoute=false;check("foreign or changed prepared snapshot blocks recovery",!await f.maybeRecoverBeforeSendCompletion()&&probes===initialProbes);preparedRoute=true;
    draft="manual";check("edited prepared text cannot reload",!await f.maybeRecoverBeforeSendCompletion()&&probes===initialProbes);draft=head.text;
    hardExpired=true;check("prepared recovery never overrides hard timeout",!await f.maybeRecoverBeforeSendCompletion()&&probes===initialProbes);hardExpired=false;
    head.submission.acceptedUserKey="already-accepted";check("accepted prepared receipt cannot use pre-click recovery",!await f.maybeRecoverBeforeSendCompletion()&&probes===initialProbes);delete head.submission.acceptedUserKey;
    changedDuringProbe=true;check("manual edit during prepared API probe blocks reload",!await f.maybeRecoverBeforeSendCompletion()&&reloads===initialReloads);changedDuringProbe=false;draft=head.text;
    now+=60000;check("exact prepared draft triggers one durable reload",await f.maybeRecoverBeforeSendCompletion()&&reloads===initialReloads+1&&head.status==="prepared"&&head.submission.prepared===true);
    now+=60000;check("prepared reload budget prevents repeat",!await f.maybeRecoverBeforeSendCompletion()&&reloads===initialReloads+1);
    const preparedWait=extract(content,"  async function waitForPreparedSendControl(","  async function adoptPreparedSubmission(");
    check("prepared send-control wait calls recovery before returning false",preparedWait.includes('reason==="completion-control-missing") void maybeRecoverBeforeSendCompletion();'));
  }
  {
    const source=extract(bg,"  const QUEUE_WAKE_ALARM=","  const SCHEDULE_STORAGE_KEY");
    let queried=null,created=[],existing=null,delivered=[];
    const api={tabs:{query:async q=>{queried=q;return [{id:1,status:"complete"},{id:2,discarded:true},{id:3,status:"loading"},{id:-1},{id:4}];},sendMessage:async(id,msg)=>{delivered.push([id,msg.type]);}},alarms:{get:async()=>existing,create:async(name,opts)=>created.push([name,opts])}};
    const f=new Function("api",source+";return {wakeQueueTabs,ensureQueueWakeAlarm};")(api);
    await f.ensureQueueWakeAlarm();check("independent background wake uses one minute alarm",created.length===1&&created[0][1].periodInMinutes===1);
    existing={};await f.ensureQueueWakeAlarm();check("existing alarm not reset on startup",created.length===1);
    await f.wakeQueueTabs();await Promise.resolve();
    check("only loaded ChatGPT tabs receive wake hint",queried.url.length===2&&JSON.stringify(delivered)==='[[1,"CQS_QUEUE_HEALTH_WAKE"],[4,"CQS_QUEUE_HEALTH_WAKE"]]');
    check("wake never activates reloads or renews",!/(tabs\.update|tabs\.reload|renewQueueLease|CQS_SCHEDULE_FIRE)/.test(source));
    const retry=extract(content,"  let reasoningPauseRetry=null;","  let queueHealthBusy=false;");
    const scope="draft-tab:7",path="/g/g-p-test/project";
    const head={id:"start",text:"Start",status:"pending",submission:null},tail={id:"tail",text:"tiếp",repeatRemaining:"unlimited"};
    const state={initialized:true,queue:[head,tail],scopeKey:scope,pausedReason:"error",lastFailureCode:"reasoning-high-unavailable",leaseToken:"t"};
    let now=1000,scopeNow=scope,acquires=0,releases=0,writes=0,starts=0,attached=false,ready=true,saveOk=true;
    const saved={queue:[head,tail],pausedReason:"error",lastFailureCode:"reasoning-high-unavailable"};
    const env={state,timeoutRolloverReceipt:()=>false,location:{pathname:path},Date:{now:()=>now},getScopeKeyForLocation:()=>scopeNow,queueStartPending:()=>false,
      canResumeReasoningPause:v=>scopeNow===v.scopeKey&&ready&&v.pausedReason==="error"&&v.lastFailureCode==="reasoning-high-unavailable"&&!v.userStopped&&!v.storageFault&&["pending","prepared"].includes(v.queue[0].status),
      manualPasteBlocksComposer:()=>attached,findConversationLimitNotice:()=>null,acquireQueueLease:async()=>{acquires++;return {ok:true}},storageGet:async()=>saved,
      applySavedQueueState:v=>Object.assign(state,v),sendLeaseMessage:async()=>{writes++;return {ok:saveOk}},serializeQueueState:v=>v,
      releaseQueueLease:async()=>{releases++},markManagerDirty:()=>{},renderUi:()=>{},requestAutoRun:()=>{starts++;}};
    const retryFn=new Function(...Object.keys(env),retry+";return retryUnsentReasoningPause;")(...Object.values(env));
    check("unsent High failure reenters normal run under lease",await retryFn()&&state.pausedReason===""&&writes===1&&acquires===releases&&starts===1);
    Object.assign(state,saved);check("reasoning retry cooldown",!await retryFn()&&writes===1);
    now+=15000;saveOk=false;check("failed save keeps pause and queue",!await retryFn()&&state.pausedReason==="error"&&state.queue[1]===tail);
    now+=15000;saveOk=true;state.userStopped=true;check("manual Stop blocks reasoning retry",!await retryFn());state.userStopped=false;
    head.status="awaiting-response";check("accepted response not reentered as unsent",!await retryFn());head.status="pending";
    attached=true;check("attachment blocks reasoning retry",!await retryFn());attached=false;
    scopeNow="draft-tab:9";check("foreign scope cannot retry",!await retryFn());scopeNow=scope;
    ready=false;check("non-ready composer blocks retry",!await retryFn());ready=true;
    check("subsequent valid retry preserves Unlimited",await retryFn()&&state.queue[1].repeatRemaining==="unlimited"&&acquires===releases);
    check("background diagnostics retain hidden snapshot",content.includes("backgroundHealth:{...queueHealth")&&content.includes("lastHiddenSampleAgeMs"));
  }
  {
    const src=extract(content,"  const FOCUS_TRACE_KEY=","  let reasoningPauseRetry=null;");
    const storageData={};
    const storage={get:async k=>({[k]:storageData[k]}),set:async values=>Object.assign(storageData,values)};
    const state={tabId:7,initialized:true,queue:[{status:"awaiting-response",submission:{acceptedUserKey:"PRIVATE",submittedAt:10}}],running:true,leaseToken:"SECRET",leaseExpiresAt:1000000,responseMonitor:{active:true,pendingUser:true},queueWaitReason:"native-stop-visible",queueWaitSince:1000};
    let focused=true,visible="visible",captures=0;
    const document={get visibilityState(){return visible;},hasFocus:()=>focused};
    const ctx={state,document,firefoxApi:{storage:{local:storage}},chromeApi:null,effectiveQueuePause:v=>v.pausedReason||"",safeFailureCode:v=>v||"",queueHealthBusy:false,queueHealth:{lastAlarmAt:0},
      isConversationViewCurrent:()=>true,getConversationTailGap:()=>null,getNativeStopButton:()=>({}),getStreamingIndicator:()=>null,getActiveWorkIndicator:()=>null,getAssistantCompletionControl:()=>null,normalizeText:v=>v,getComposerText:()=>"",getSendButton:()=>null,reasoningEffortStatus:()=>"high",reasoningPreference:{stage:"idle"},captureQueueDiagnostic:()=>{captures++;}};
    const f=new Function(...Object.keys(ctx),src+";return {recordQueueFocusTrace,preserveUnfocusedDiagnostic,flush:()=>focusTraceWrites};")(...Object.values(ctx));
    f.recordQueueFocusTrace("tick",1000);focused=false;f.recordQueueFocusTrace("blur",1100);await f.flush();
    const key="cqs_queue_focus_trace_v1:7";
    check("blur while visible logs focus loss immediately",storageData[key].events[0].event==="focus-lost"&&captures===1);
    visible="hidden";f.recordQueueFocusTrace("visibilitychange",1200);f.recordQueueFocusTrace("tick",6000);f.recordQueueFocusTrace("tick",11000);await f.flush();
    check("unchanged hidden ticks rate limited",storageData[key].events.length===2);
    state.queueWaitReason="conversation-view-not-current";f.recordQueueFocusTrace("tick",16000);await f.flush();
    check("hidden state change saved before focus",storageData[key].lastUnfocused.waitReason==="conversation-view-not-current");
    focused=true;visible="visible";f.recordQueueFocusTrace("focus",76000);await f.flush();
    check("focus records timer gap without replacing last unfocused",storageData[key].lastGap.tickGapMs===60000&&storageData[key].lastUnfocused.atMs===16000&&storageData[key].events.at(-1).event==="focus-regained");
    check("compact trace does not leak prompt receipt or lease token",!JSON.stringify(storageData[key]).includes("PRIVATE")&&!JSON.stringify(storageData[key]).includes("SECRET"));
    f.preserveUnfocusedDiagnostic({trigger:"focus-lost",reason:"entry"});focused=false;f.preserveUnfocusedDiagnostic({trigger:"queue-error",reason:"failure"});focused=true;f.preserveUnfocusedDiagnostic({trigger:"manual",reason:"new"});await f.flush();
    check("manual export cannot replace preserved hidden failure or entry",storageData["cqs_queue_unfocused_entry_v1:7"].reason==="entry"&&storageData["cqs_queue_unfocused_failure_v1:7"].reason==="failure");
    for(let i=0;i<250;i++)f.recordQueueFocusTrace("blur",80000+i);await f.flush();
    check("focus journal bounded to 240 entries",storageData[key].events.length===240);
    const bgsrc=extract(bg,"  const QUEUE_WAKE_ALARM=","  const SCHEDULE_STORAGE_KEY");
    const bf=new Function("api",bgsrc+";return {appendQueueProbe,flush:()=>queueProbeWrites};")({storage:{local:storage}});
    await bf.appendQueueProbe(7,{kind:"sent",atMs:1000});
    await bf.appendQueueProbe(7,{kind:"sent",atMs:61000});
    const bk="cqs_queue_background_trace_v1:7";
    check("background records missing reply independently of page",storageData[bk].events.some(e=>e.kind==="no-reply-by-next-alarm"&&e.elapsedMs===60000));
    await bf.appendQueueProbe(7,{kind:"ack",atMs:62000,probeAtMs:1000});
    check("late previous ack cannot clear newer pending probe",storageData[bk].pending===61000);
    await bf.appendQueueProbe(7,{kind:"ack",atMs:62001,probeAtMs:61000});
    check("current ack clears matching pending probe",storageData[bk].pending===0);
    await bf.appendQueueProbe(7,{kind:"sent",atMs:70000});await bf.appendQueueProbe(7,{kind:"discarded",atMs:130000});
    check("discarded tab recorded without delivery",storageData[bk].pending===0&&storageData[bk].events.at(-1).kind==="discarded");
    check("diagnostic export retains all separate trace fields",content.includes("previous: previous || null, current, focusTrace,backgroundTrace,unfocusedEntry,unfocusedFailure"));
  }
  const chromeChunks=new Function(extract(bg,"  function* archiveChunkMessages(","  function registerArchiveDownloadPort(")+";return archiveChunkMessages;")();
  const binary=Uint8Array.from({length:150123},(_,i)=>i%256).buffer;
  const jsonChunks=JSON.parse(JSON.stringify([...chromeChunks(binary,0,true)]));
  const recovered=Uint8Array.from(jsonChunks.flatMap(chunk=>chunk.buffer.data));
  check("Chrome archive JSON chunk roundtrip",jsonChunks.length===3&&recovered.length===binary.byteLength&&recovered.every((v,i)=>v===i%256)&&jsonChunks.at(-1).loaded===binary.byteLength);
  const nativeChunk=[...chromeChunks(binary,7,false)][0];
  check("Firefox retains ArrayBuffer transport",nativeChunk.buffer===binary&&nativeChunk.loaded===binary.byteLength+7);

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

  // Structured transcript fixtures exercise the real helpers (no network).
  const branchCode=extract(capi,"  function readActiveBranch(","  function scanMessageForFileRefs(");
  const transcript=new Function("scanMessageForFileRefs",branchCode+";return {readActiveBranch,visibleTranscript};")((m,c)=>m.metadata?.attachment?[{name:"file.txt",fileId:"file-12345678",role:m.author.role}]:[]);
  const msg=(id,role,parts,extra={})=>({id,author:{role},content:{content_type:"text",parts},...extra});
  const mapping={root:{parent:null,message:null},u:{parent:"root",message:msg("u","user",["first"])},analysis:{parent:"u",message:msg("analysis","assistant",["PRIVATE"],{channel:"analysis"})},tool:{parent:"analysis",message:msg("tool","tool",["PRIVATE TOOL"])},a:{parent:"tool",message:msg("a","assistant",["answer\n\n\n```js\nlet x=1;\n```"],{channel:"final"})},u2:{parent:"a",message:msg("u2","user",["second"],{metadata:{attachment:true}})},alt:{parent:"u",message:msg("alt","assistant",["alternate"])},hidden:{parent:"u2",message:msg("hidden","assistant",["hidden"],{metadata:{is_visually_hidden_from_conversation:true}})},leaf:{parent:"hidden",message:msg("leaf","assistant",["last"],{channel:"final"})}};
  const tree={mapping,current_node:"leaf"};
  const visible=transcript.visibleTranscript(tree,"abcdefgh");
  check("API transcript follows current branch and excludes reasoning, tools, hidden messages and alternate replies",visible.complete&&visible.turns.map(x=>x.messageId).join(",")==="u,a,u2,leaf");
  check("API transcript preserves multiline code and attachment references",visible.turns[1].markdown.includes("\n\n\n")&&visible.turns[2].attachments[0].name==="file.txt");
  check("API transcript refuses missing parents, missing current node and cycles",!transcript.readActiveBranch({...tree,current_node:"missing"}).complete&&!transcript.readActiveBranch({mapping,current_node:""}).complete&&!transcript.readActiveBranch({mapping:{loop:{parent:"loop"}},current_node:"loop"}).complete&&!transcript.readActiveBranch({mapping:{leaf:{parent:"absent"}},current_node:"leaf"}).complete);
  const unknown={mapping:{root:{parent:null},u:{parent:"root",message:msg("u","user",[{type:"unknown",secret:"not text"}])}},current_node:"u"};
  check("unsupported structured content does not masquerade as a complete transcript",!transcript.visibleTranscript(unknown,"abcdefgh").complete);
  const exportSource=load("export/conversation-export.js"),archiveSource=load("export/archive-export.js");
  check("both export actions share API-first snapshot and ZIP reuses it",exportSource.includes("await structuredApi.readConversation()")&&archiveSource.includes("snapshot:result.snapshot")&&archiveSource.includes("const complete = Boolean(result.complete);"));
  check("modern role selectors and conservative virtual DOM fallback",exportSource.includes("[data-accepted-prompt-id]")&&exportSource.includes("data-message-role")&&exportSource.includes("metrics.client*0.75")&&exportSource.includes("reachedTop && reachedBottom && hasContiguousExplicitTurnOrder(collection)"));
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
  const repeatHelpers=extract(content,"  function normalizeRepeatRemaining(","  function serializeQueueState(");
  const repeats=new Function(repeatHelpers+";return {normalizeRepeatRemaining,queueRemainingSends,consumeCompletedRepeat};")();
  const restore = new Function("state","uid","safeFailureCode","normalizeRepeatRemaining",extract(content,"  function applySavedQueueState(","  async function migrateDraftScopeToConversation(")+";return applySavedQueueState;")(state,()=>"fixture",v=>v||"",repeats.normalizeRepeatRemaining);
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
  check("queue setting stored separately and live changes observed",content.includes("QUEUE_SETTINGS.keys.some")&&content.includes("maxQueue: state.maxQueue")&&load("popup/popup.js").includes("api.storage.local.set(QUEUE_SETTINGS.limitWrite(limit))"));
  check("legacy saved limit is still readable",limits.readLimit({[limits.key]:123}).limit===123);
  const limitPair=limits.limitWrite(321);
  check("durable global setting survives a default legacy mirror",limits.readLimit({...limitPair,[limits.key]:10}).limit===321);
  check("durable global setting survives missing mirror",limits.readLimit({[limits.recordKey]:limitPair[limits.recordKey]}).limit===321);
  check("explicit reset to 10 overrides an older custom configuration",limits.readLimit({...limitPair,...limits.limitWrite(10)}).limit===10);
  check("temporarily missing configuration retains a known live limit",limits.readLimit({},321).limit===321&&limits.readLimit({},321).source==="memory");
  check("true fresh installation defaults to 10 but malformed storage is not a default",limits.readLimit({}).limit===10&&limits.readLimit({[limits.key]:"bad"}).limit===null);
  check("popup input has no misleading initial default and autosaves valid edits",!load("popup/popup.html").includes('value="10" required disabled')&&load("popup/popup.js").includes('elements.maxQueue.addEventListener("input"'));
  check("rollover refresh does not overwrite global config",content.includes("await refreshQueueLimit();")&&!content.includes("storageWriteKey(QUEUE_SETTINGS.key"));
  check("read stored settings in a single operation",await limits.getStoredValues({storage:{local:{get:async keys=>{if(keys.length!==2)throw Error("bad keys");return limitPair;}}}})===limitPair);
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

  // Synthetic DOM derived from the sanitized 2026-12-04 report.
  function el(attrs={},children=[],visible=true) {
    const n={attrs,children,visible,parentElement:null,
      getAttribute:k=>Object.hasOwn(attrs,k)?attrs[k]:null,
      hasAttribute:k=>Object.hasOwn(attrs,k),
      matches(s){return s.split(",").some(q=>{
        const selector=q.trim();
        const parts=[...selector.matchAll(/\[([\w-]+)(?:='([^']*)')?\]/g)];
        if(!parts.length||selector.replace(/\[([\w-]+)(?:='([^']*)')?\]/g,""))return false;
        return parts.every(([,k,v])=>this.hasAttribute(k)&&(v===undefined||this.getAttribute(k)===v));
      });},
      closest(s){for(let p=this;p;p=p.parentElement)if(p.matches(s))return p;return null;},
      querySelectorAll(s){return this.children.flatMap(c=>[...(c.matches(s)?[c]:[]),...c.querySelectorAll(s)]);}
    };
    children.forEach(c=>c.parentElement=n);return n;
  }
  const modernFn=new Function("isVisible","isCqsUi",extract(content,"  function getModernTurnEvidence(","  function getAssistantCompletionControl(")+";return getModernTurnEvidence;")(n=>n.visible,()=>false);
  function modernFixture(status="complete",finalMarker=true) {
    const body=el({"data-markdown-text-style":"assistant-message"});
    const final=el(finalMarker?{"data-final-response":"","data-chatgpt-assistant-response":""}:{"data-chatgpt-assistant-response":""},[el({"data-response-body":"fixture"},[body])]);
    const prompt=el({"data-accepted-prompt-id":"fixture-prompt"},[]);
    const outer=el({"data-talvt-turn-state":status},[el({},[prompt,final]),el({"data-markdown-copy":"exclude"})]);
    const transcript=el({"data-rail-chat-transcript":"true"},[el({"data-turn-key":"fixture-turn"},[outer])]);
    return {body,final,outer,transcript,prompt};
  }
  const done=modernFixture();
  check("real diagnostic structure completes without a legacy Copy control",modernFn(done.body).node===done.final);
  for(const status of ["running","pending","loading","unknown",""]) {
    const t=modernFixture(status);
    check("modern nonterminal state blocks "+(status||"empty"),modernFn(t.body).node===null);
  }
  const partial=modernFixture("complete",false);
  check("complete state without final assistant response is insufficient",modernFn(partial.body).node===null);
  const hidden=modernFixture();hidden.final.visible=false;
  check("hidden final response is not completion evidence",modernFn(hidden.body).node===null);
  const newer=el({"data-talvt-turn-state":"running"});done.transcript.children.push(newer);newer.parentElement=done.transcript;
  check("historical completed turn cannot authorize send during newer turn",modernFn(done.body).node===null);
  const noState=el({"data-markdown-text-style":"assistant-message"});
  check("old layout still uses legacy detector",modernFn(noState)===null);
  const accepted=modernFixture();
  const modernDoc={querySelectorAll:s=>accepted.transcript.querySelectorAll(s)};
  const modernTurns=new Function("document","isCqsUi","isVisible",turnSource+";return getConversationTurns;")(modernDoc,()=>false,n=>n.visible)();
  check("accepted prompt and final assistant are separate roles",modernTurns.length===2&&modernTurns[0].role==="user"&&modernTurns[1].role==="assistant");
  check("draft and busy guards remain intact",content.includes("if (normalizeText(getComposerText()))")&&content.includes('if (getNativeStopButton()) return "native-stop-visible";')&&content.includes('if (getStreamingIndicator()) return "streaming";')&&content.includes('if (getActiveWorkIndicator()) return "active-work";'));

  const startGate=new Function("state",extract(content,"  function queueStartPending(","  function queueStartEditable(")+";return queueStartPending;")({});
  check("no delay for regular queue",!startGate({},1000)&&!startGate({queueStartAt:0},1000));
  check("scheduled start blocks before time",startGate({queueStartAt:2000},1999));
  check("scheduled start permits at or after time",!startGate({queueStartAt:2000},2000)&&!startGate({queueStartAt:2000},2001));
  check("invalid schedule does not become an arbitrary time",!startGate({queueStartAt:"2000"},1000)&&!startGate({queueStartAt:NaN},1000));
  restore({queueStartAt:2000,queue:[{text:"fixture",status:"pending"}]});
  check("scheduled queue survives storage restore",state.queueStartAt===2000&&state.queue.length===1);
  restore({queue:[{text:"fixture",status:"pending"}]});
  check("old queue state has no scheduled delay",state.queueStartAt===0);
  const armingState={queueStartAt:Date.now()+60000,queue:[{text:"fixture"}]};
  let armed=0;
  const scheduleArm=new Function("state","renderUi","setTimeout","queueStartPending",extract(content,"  function requestAutoRun(","  function queueScopeReadyForInput(")+";return requestAutoRun;")(armingState,()=>{},()=>armed++,()=>startGate(armingState));
  scheduleArm();
  check("future queue never arms automatic send",armed===0&&!armingState.autoRunArmed);
  armingState.queueStartAt=Date.now()-1;scheduleArm();
  check("due queue arms normal run",armed===1&&armingState.autoRunArmed);
  const startSource=extract(content,"  async function startQueue(","  let scheduled = false;");
  check("schedule is rechecked under conversation lease",startSource.indexOf("queueStartPending()",startSource.indexOf("applySavedQueueState(latestSaved)"))>0);
  check("due schedule is consumed and persisted before first send",startSource.indexOf("state.queueStartAt = 0;")<startSource.indexOf("await sendOne(current)")&&startSource.indexOf("await storageSet(state)")<startSource.indexOf("await sendOne(current)"));
  check("cancel schedule pauses instead of sending immediately",content.includes('action === "cancel-queue-start"')&&content.includes('if (state.queue.length && !state.pausedReason) state.pausedReason = "stopped";'));

  const rolloverHelpers=extract(content,"  function projectSegment(","  function renderRolloverSettings(");
  const rollover=new Function("normalizeRepeatRemaining",rolloverHelpers+";return {projectFromConversationPath,isVerifiedProjectDraft,planRollover,validRolloverJournal,rolloverProjectPath,canFallbackToProject,compatibleRolloverDraft,canRecoverBlankRolloverRoute,carriedRolloverDraftMatches};")(repeats.normalizeRepeatRemaining);
  check("project route is exact",rollover.projectFromConversationPath("/g/g-p-test/c/abcdefgh")==="g-p-test"&&!rollover.projectFromConversationPath("/c/abcdefgh"));
  check("never transfer across project or into existing chat",rollover.isVerifiedProjectDraft("/g/g-p-test/project","g-p-test")&&!rollover.isVerifiedProjectDraft("/g/g-p-other/project","g-p-test")&&!rollover.isVerifiedProjectDraft("/g/g-p-test/c/abcdefgh","g-p-test"));
  const savedRollover={rolloverId:"fixture",pausedReason:"error",newConversationMessage:"handoff",queue:[{id:"a",text:"old",status:"awaiting-response"},{id:"b",text:"next",status:"pending"},{id:"c",text:"later",status:"pending"}]};
  const planned=rollover.planRollover(savedRollover,"fixture","draft-tab:12");
  check("handoff precedes all unsent items",planned.target.queue.map(x=>x.text).join(",")==="handoff,next,later");
  check("submitted head retained in original scope as uncertain",planned.source.queue.length===1&&planned.source.queue[0].id==="a"&&planned.source.queue[0].status==="uncertain");
  check("transfer token mismatch fails closed",rollover.planRollover(savedRollover,"wrong","draft-tab:12")===null);
  check("handoff failure cannot trigger recursive rollover",rollover.planRollover({...savedRollover,queue:[{kind:"rollover",text:"handoff"}]},"fixture","draft-tab:12")===null);
  check("new conversation prompt persists",(()=>{restore({newConversationMessage:"handoff",queue:[{text:"x",kind:"rollover"}]});return state.newConversationMessage==="handoff"&&state.queue[0].kind==="rollover"})());
  check("handoff prompt not mirrored into DOM attributes",!content.includes("dataset.cqsSaved")&&content.includes("rolloverInputState = new WeakMap()"));
  check("retry at length limit does not reset uncertain items",content.indexOf("await retryConversationRollover(true);")>=0&&content.indexOf("await retryConversationRollover(true);")<content.indexOf('const uncertain = state.queue.filter'));
  check("rollover settings persist under existing lease",content.includes("const lease=await acquireQueueLease(scope);")&&content.includes("await storageSet(state,scope)"));
  check("rollover uses migrated conversation scope after draft creation",content.includes("prepareConversationRollover(state.activeRunScope || runScope)"));
  const limitSource=extract(content,"  const LENGTH_NOTICE", "  function projectFromConversationPath(");
  const noticeText="You've reached the maximum length for this conversation, but you can keep talking by starting a new chat.";
  function detectLimit({text=noticeText,visible=true,excluded=false,button=true,shell=false,portal=false,earlier=false,unrelated=false}={}) {
    const btn={textContent:"Start new chat",disabled:false,getAttribute:()=>null,closest:()=>null};
    const leaf={textContent:text,children:[],closest:s=>excluded?{}:shell&&s.includes("[data-chatgpt-assistant-response]")?row:null};
    const row={textContent:text+(button?(unrelated?" unrelated ":" ")+"Start new chat":""),contains:n=>n===row||n===leaf||n===btn,querySelectorAll:()=>button?[btn]:[]};
    const first={textContent:noticeText,children:[],closest:()=>null};
    const root={querySelectorAll:()=>portal?[]:earlier?[first,leaf]:[leaf]};
    const body={querySelectorAll:()=>[leaf]};
    row.parentElement=portal?body:root;
    leaf.parentElement=row;
    first.parentElement=root;
    return new Function("document","isVisible","isCqsUi",limitSource+";return findConversationLimitNotice;")({querySelectorAll:()=>[root],body},n=>n===leaf?visible:true,()=>false)();
  }
  check("exact length notice plus native button recognized",Boolean(detectLimit()?.button));
  check("exact text-only length notice recognized",detectLimit({button:false})?.button===null);
  check("rate limit or generic error does not trigger rollover",detectLimit({text:"You've reached your usage limit"})===null);
  check("quoted conversation warning in user or assistant content ignored",detectLimit({excluded:true})===null);
  check("hidden length notice ignored",detectLimit({visible:false})===null);
  check("native paired banner inside assistant shell is recognized",Boolean(detectLimit({shell:true})?.button));
  check("assistant shell text alone cannot authorize transfer",detectLimit({shell:true,button:false})===null);
  check("native portal banner outside main is recognized",Boolean(detectLimit({portal:true})?.button));
  check("portal text without button cannot authorize transfer",detectLimit({portal:true,button:false})===null);
  check("paired banner preferred over preceding text-only warning",Boolean(detectLimit({earlier:true})?.button));
  check("unrelated new-chat button is not paired",detectLimit({shell:true,unrelated:true})===null);
  check("rollover diagnostics report notice and project without prompt",content.includes("lengthNotice: Boolean(limitNotice)")&&content.includes("handoffConfigured: Boolean(state.newConversationMessage.trim())")&&content.includes("rolloverBlock: state.rolloverBlock"));
  check("rollover transfer checks real lease expiry",content.includes('locks.some(lock=>lock.expiresAt<=Date.now()+1000)'));
  // Sanitized structure from the actual 2026-12-05 maximum-length HTML:
  // sibling in_progress turn, native aside[role=alert], three nested text
  // wrappers, and an action row. No conversation text or identifiers.
  function actualAlertFixture({role="alert",quoted=false,disabled=false,compact=false,hidden=false,button=true,sidebar=false}={}) {
    // Tag-aware fixture: unlike the older flat mock, closest() really
    // traverses the ancestor chain and honors aside:not([role='alert']).
    function element(tag,attrs={},children=[],value="") {
      const node={tag,attrs,children,parentElement:null,disabled:attrs.disabled===true,visible:!attrs.hidden,
        get textContent(){return value+children.map(c=>c.textContent).join("");},
        getAttribute(k){return Object.hasOwn(attrs,k)?String(attrs[k]):null;},
        matches(selectors){return selectors.split(",").some(raw=>{
          let sel=raw.trim();
          const not=sel.match(/:not\(([^)]+)\)$/);
          if(not){if(this.matches(not[1]))return false;sel=sel.slice(0,not.index);}
          const name=sel.match(/^[a-z][a-z0-9-]*/i);
          if(name&&name[0]!==tag)return false;
          if(name)sel=sel.slice(name[0].length);
          const parts=[...sel.matchAll(/\[([\w-]+)(?:='([^']*)')?\]/g)];
          if(sel.replace(/\[([\w-]+)(?:='([^']*)')?\]/g,""))return false;
          return Boolean(name||parts.length)&&parts.every(([,k,v])=>Object.hasOwn(attrs,k)&&(v===undefined||String(attrs[k])===v));
        });},
        closest(s){for(let n=this;n;n=n.parentElement)if(n.matches(s))return n;return null;},
        querySelectorAll(s){return children.flatMap(c=>[...(c.matches(s)?[c]:[]),...c.querySelectorAll(s)]);},
        contains(other){for(let n=other;n;n=n.parentElement)if(n===this)return true;return false;},
        clicks:0,click(){this.clicks++;}
      };
      children.forEach(c=>c.parentElement=node);return node;
    }
    const leaf=element("div",{},[],noticeText);
    const action=element("button",{type:"button",disabled},[],"Start new chat");
    const rowChildren=[element("div",{},[element("div",{},[leaf])]),...(button?[element("div",{},[action])]:[])];
    const alert=element("aside",{role,hidden},compact?[leaf,...(button?[action]:[])]:[element("div",{},[element("div",{},rowChildren)])]);
    const turn=element("div",{"data-talvt-turn-state":"in_progress"},[element("div",{"data-chatgpt-assistant-response":"","data-final-response":""})]);
    const wrapper=element("div",quoted?{"data-markdown-text-style":"assistant-message"}:{},[turn,alert]);
    const main=element("main",{},[sidebar?element("aside",{},[wrapper]):wrapper]);
    const body=element("body",{},[main]);
    const doc={body,querySelectorAll:s=>body.querySelectorAll(s)};
    const visible=n=>{for(let x=n;x;x=x.parentElement)if(!x.visible)return false;return true;};
    const funcs=new Function("document","isVisible","isCqsUi",limitSource+";return {findConversationLimitNotice,throwIfConversationLimit,ConversationLimitError};")(doc,visible,()=>false);
    return {doc,action,leaf,alert,turn,funcs};
  }
  const actualAlert=actualAlertFixture();
  check("actual native aside alert with sibling in_progress turn is detected",actualAlert.funcs.findConversationLimitNotice()?.button===actualAlert.action);
  check("compact native aside alert is detected",Boolean(actualAlertFixture({compact:true}).funcs.findConversationLimitNotice()?.button));
  check("actual native aside text-only alert is detected",actualAlertFixture({button:false}).funcs.findConversationLimitNotice()?.button===null);
  check("ordinary aside is still excluded",actualAlertFixture({role:"complementary"}).funcs.findConversationLimitNotice()===null);
  check("alert nested within ordinary sidebar is excluded",actualAlertFixture({sidebar:true}).funcs.findConversationLimitNotice()===null);
  check("alert quoted within assistant markdown is excluded",actualAlertFixture({quoted:true}).funcs.findConversationLimitNotice()===null);
  check("hidden native alert cannot authorize navigation",actualAlertFixture({hidden:true}).funcs.findConversationLimitNotice()===null);
  check("disabled native Start new chat cannot be clicked",actualAlertFixture({disabled:true}).funcs.findConversationLimitNotice()?.button===null);
  let caughtNative=false;
  try {actualAlert.funcs.throwIfConversationLimit();} catch(error) {caughtNative=error instanceof actualAlert.funcs.ConversationLimitError;}
  check("actual alert throws length exception rather than waiting for completion",caughtNative);
  const waitFinish=new Function("state","getScopeKeyForLocation","getLastAssistantSignature","throwIfConversationLimit",extract(content,"  async function waitForResponseFinished(","  async function sendScheduledText(")+";return waitForResponseFinished;")({activeRunScope:"conversation:fixture",abort:false},()=>"conversation:fixture",()=>"",actualAlert.funcs.throwIfConversationLimit);
  let escapedWait=false;
  try {await waitFinish({},1000);} catch(error) {escapedWait=error instanceof actualAlert.funcs.ConversationLimitError;}
  check("after-send wait exits immediately on actual native alert",escapedWait);
  const navState={rolloverId:"fixture",rolloverJournal:{id:"fixture",sourcePath:"/g/g-p-test/c/abcdefgh"},rolloverNavigationAt:0,rolloverBlock:""};
  let sameTabNavigation=0;
  const nav=new Function("state","location","navigateCleanRollover",extract(content,"  function navigateConversationRollover(","  async function navigateCleanRollover(")+";return navigateConversationRollover;")(navState,{pathname:navState.rolloverJournal.sourcePath},j=>{if(j.id==="fixture")sameTabNavigation++;});
  nav();
  check("persisted legacy journal uses same-tab navigation, not native click",actualAlert.action.clicks===0&&sameTabNavigation===1);
  check("diagnostics include native alert type without message text",content.includes('lengthNativeAlert: Boolean(limitNotice?.node?.closest("aside[role=\'alert\']"))')&&content.includes('alerts: "[role=\'alert\']"'));
  // Work report: native accepted-prompt turn is complete; no assistant body.
  const workSource=extract(content,"  function isWorkComposer(","  function getAssistantCompletionControl(");
  function workFixture({label="Work with ChatGPT",status="complete",newer=false,approval=false,wrongTimeline=false,hidden=false}={}) {
    const input=el({"contenteditable":"true","data-composer-markdown":"","aria-label":label});
    const user=el({"data-accepted-prompt-id":"fixture"},[],!hidden);
    const turn=el({"data-talvt-turn-state":status},[user]);
    const key=el({"data-turn-key":"fixture-turn"},[turn]);
    const transcript=el({"data-rail-chat-transcript":"true"},newer?[key,el({"data-talvt-turn-state":"running"})]:[key]);
    const timeline=el(wrongTimeline?{}:{"data-app-action-timeline-scroll":""},[transcript]);
    const pending=el({"role":"dialog"});
    const doc={querySelectorAll:()=>approval?[pending]:[]};
    const get=new Function("document","isVisible","isCqsUi","isTerminalWorkElement","normalizeText","getLatestConversationRole","isConversationViewCurrent","getLatestUserTurn","getComposerInput",workSource+";return {getWorkTurnEvidence,getCurrentWorkCompletion};")(doc,n=>n.visible,()=>false,()=>false,v=>String(v||"").trim(),()=>"user",()=>true,()=>user,()=>input);
    return {input,user,turn,get};
  }
  check("Work terminal accepted prompt can complete without assistant Markdown",Boolean(workFixture().get.getCurrentWorkCompletion()));
  check("ordinary Chat cannot use Work completion exception",!workFixture({label:"Ask ChatGPT"}).get.getCurrentWorkCompletion());
  for(const status of ["running","pending","loading","unknown",""])check("Work nonterminal turn blocks "+(status||"empty"),!workFixture({status}).get.getCurrentWorkCompletion());
  check("Work historical turn cannot authorize send",!workFixture({newer:true}).get.getCurrentWorkCompletion());
  check("Work approval dialog blocks continuation",!workFixture({approval:true}).get.getCurrentWorkCompletion());
  check("Work requires actual timeline ancestry",!workFixture({wrongTimeline:true}).get.getCurrentWorkCompletion());
  check("hidden Work accepted prompt cannot complete",!workFixture({hidden:true}).get.getCurrentWorkCompletion());
  check("Work after-send completion is tied to a new accepted prompt",content.includes('getTurnIdentity(work.user, "user") !== userKeyBefore')&&content.includes('getTurnIdentity(work.user, "user") === state.responseMonitor.lastUserKey'));
  // Use the real lease functions with simulated Firefox storage and clock.
  const cloneLease = x => JSON.parse(JSON.stringify(x));
  let localLease = {}, oldLease = {}, failSession = false, failLocal = false;
  const key = "cqs_queue_sender_session_leases_v1";
  const apiLease = {storage:{
    local:{get:async()=>{if(failLocal)throw Error("private fixture");return cloneLease(localLease);},set:async v=>{if(failLocal)throw Error("private fixture");localLease={...localLease,...cloneLease(v)};}},
    session:{get:async()=>{if(failSession)throw Error("private fixture");return cloneLease(oldLease);}}
  }};
  const leaseCode=extract(bg,"  const QUEUE_LEASE_TTL_MS", "  function claimLegacyQueue(");
  const makeLease=new Function("api",leaseCode+";return {acquireQueueLease,renewQueueLease,releaseQueueLease,transferQueueLease,saveQueueUnderLease};");
  const ls=makeLease(apiLease);
  const tabA={tab:{id:1}}, tabB={tab:{id:2}}, scope="conversation:fixture";
  const first=await ls.acquireQueueLease({scopeKey:scope},tabA);
  check("durable lease acquired with real background logic",first.ok&&first.token&&localLease[key].version===2);
  const restarted=makeLease(apiLease);
  check("background restart cannot grant second owner",(await restarted.acquireQueueLease({scopeKey:scope},tabB)).reason==="owned-by-another-tab");
  check("wrong token cannot renew",(await restarted.renewQueueLease({scopeKey:scope,token:"wrong"},tabA)).ok===false);
  await restarted.releaseQueueLease({scopeKey:scope,token:first.token},tabB);
  check("wrong tab cannot release",(await restarted.acquireQueueLease({scopeKey:scope},tabB)).ok===false);
  await restarted.releaseQueueLease({scopeKey:scope,token:first.token},tabA);
  check("released lease can be acquired by another tab",(await restarted.acquireQueueLease({scopeKey:scope},tabB)).ok===true);
  localLease={};oldLease={[key]:{version:1,leases:{[scope]:{tabId:1,token:"old",expiresAt:Date.now()+12000}}}};
  check("legacy session lease is preserved during migration",(await makeLease(apiLease).acquireQueueLease({scopeKey:scope},tabB)).reason==="owned-by-another-tab");
  localLease={};failSession=true;
  check("unreadable legacy store waits out old TTL",(await makeLease(apiLease).acquireQueueLease({scopeKey:scope},tabB)).reason==="lease-migration-wait");
  check("migration wait survives background restart",(await makeLease(apiLease).acquireQueueLease({scopeKey:scope},tabB)).reason==="lease-migration-wait");
  failSession=false;localLease={};oldLease={};
  const throttle=makeLease(apiLease), sA="conversation:fixture-a", sB="conversation:fixture-b";
  const aLease=await throttle.acquireQueueLease({scopeKey:sA},tabA);
  const bLease=await throttle.acquireQueueLease({scopeKey:sB},tabB);
  check("two independent conversations acquire simultaneously",aLease.ok&&bLease.ok&&aLease.token!==bLease.token);
  check("new lease tolerates one-minute hidden-tab throttling",aLease.expiresAt-Date.now()>120000);
  // Simulate more than 14 seconds of time passing without a timer callback.
  localLease[key].leases[sA].expiresAt=Date.now()+90000;
  check("delayed renewal retains owner",(await throttle.renewQueueLease({scopeKey:sA,token:aLease.token},tabA)).ok);
  const snap={scopeKey:sA,queue:[{text:"fixture",status:"awaiting-response"}]};
  check("owner can persist a queue snapshot",(await throttle.saveQueueUnderLease({scopeKey:sA,token:aLease.token,snapshot:snap},tabA)).ok);
  check("other tab cannot write owner snapshot",!(await throttle.saveQueueUnderLease({scopeKey:sA,token:aLease.token,snapshot:snap},tabB)).ok);
  localLease[key].leases[sA].expiresAt=Date.now()-1;
  check("expired owner cannot overwrite snapshot",!(await throttle.saveQueueUnderLease({scopeKey:sA,token:aLease.token,snapshot:snap},tabA)).ok);
  const successor=await throttle.acquireQueueLease({scopeKey:sA},tabB);
  check("successor has distinct token and old writes remain fenced",successor.ok&&successor.token!==aLease.token&&!(await throttle.saveQueueUnderLease({scopeKey:sA,token:aLease.token,snapshot:snap},tabA)).ok);
  check("other conversation retains own token",localLease[key].leases[sB].token===bLease.token);
  check("lease-only pause automatically restores pending work",(()=>{restore({pausedReason:"error",failureCode:"lease-lost",queue:[{text:"fixture",status:"pending"}]});return state.pausedReason===""&&state.queue[0].status==="pending"})());
  check("uncertain send stays paused even after lease loss",(()=>{restore({pausedReason:"error",failureCode:"lease-lost",queue:[{text:"fixture",status:"sending"}]});return state.pausedReason==="error"&&state.queue[0].status==="uncertain"})());
  check("manual stop is not auto resumed",(()=>{restore({pausedReason:"stopped",failureCode:"lease-lost",queue:[{text:"fixture",status:"pending"}]});return state.pausedReason==="stopped"})());
  check("accepted but unfinished head is not removed",content.includes("if (outcome.submitted && outcome.completed)")&&content.includes("if (!state.leaseInterrupted) await storageSet(state, finalRunScope)"));
  failLocal=true;
  let refused=false;try{await makeLease(apiLease).acquireQueueLease({scopeKey:scope},tabA);}catch(_){refused=true;}
  check("local storage errors never grant an in-memory lease",refused);
  const safeReply=new Function(extract(bg,"  function queueLeaseReply(","  api.runtime.onMessage.addListener(")+";return queueLeaseReply;")();
  check("background storage failure is a structured reply",(await safeReply(Promise.reject(Error("private fixture")))).reason==="lease-storage-unavailable");
  check("no fabricated client lease",!content.includes("local-\${uid()}")&&!content.includes("response.token ||")&&content.includes("response.ok !== true"));
  check("normal and scheduled sends renew before click",content.includes("await ensureQueueLeaseBeforeSend(snapshot.scopeKey);\n    assertReadyForSubmission(snapshot, item.text, item)")&&content.includes("await ensureQueueLeaseBeforeSend(snapshot.scopeKey);\n      assertReadyForSubmission(snapshot, text)"));
  check("lease error diagnostics include sanitized reason",content.includes('captureQueueDiagnostic("queue-lock",reason,"acquire-lease")')&&content.includes("normalizeLeaseFailure(state.leaseFailure)"));
  const resumeFn=new Function(extract(content,"  function getQueueResumeState(","  function renderUi(")+";return getQueueResumeState;")();
  const pausedFixture={queue:[{status:"pending"}],pausedReason:"stopped"};
  check("stopped nonempty queue has Resume",resumeFn(pausedFixture).visible&&resumeFn(pausedFixture).enabled&&!resumeFn(pausedFixture).retry);
  check("error queue has Retry",resumeFn({...pausedFixture,pausedReason:"error"}).retry);
  check("empty or normally running queue hides Resume",!resumeFn({...pausedFixture,queue:[]}).visible&&!resumeFn({...pausedFixture,running:true}).visible);
  check("0st.json local stop without durable pause exposes Resume",resumeFn({...pausedFixture,pausedReason:"",userStopped:true}).enabled&&!resumeFn({...pausedFixture,pausedReason:"",userStopped:true}).retry);
  check("idle lock timeout exposes Retry",resumeFn({...pausedFixture,pausedReason:"",leaseFailure:"lease-timeout"}).enabled&&resumeFn({...pausedFixture,pausedReason:"",leaseFailure:"lease-timeout"}).retry);
  const hiddenRun={queue:[{status:"awaiting-response"}],running:true,activeRunScope:"conversation:abc",leaseScope:"conversation:abc",leaseToken:"lease",leaseExpiresAt:Date.now()-1,runPromise:Promise.resolve(),queueWaitPhase:"after-send"};
  check("expired hidden-tab lease exposes running Retry",resumeFn(hiddenRun).stalled&&resumeFn(hiddenRun).enabled);
  check("lease transfer cannot expose expired-lock Retry",!resumeFn({...hiddenRun,leaseTransferInFlight:true}).visible);
  check("normal active work is not a stalled response",!resumeFn({...hiddenRun,leaseExpiresAt:Date.now()+180000,queueWaitReason:"active-work",queueWaitSince:Date.now()-120000}).visible);
  check("ambiguous wait exposes Retry after sixty seconds",resumeFn({...hiddenRun,leaseExpiresAt:Date.now()+180000,queueWaitReason:"completion-control-missing",queueWaitSince:Date.now()-61000}).stalled);
  check("short wait does not expose Retry",!resumeFn({...hiddenRun,leaseExpiresAt:Date.now()+180000,queueWaitReason:"completion-control-missing",queueWaitSince:Date.now()-1000}).visible);
  check("explicit Stop wins over running retry",!resumeFn({...hiddenRun,userStopped:true}).visible);
  check("resume is blocked by unsafe scope, active run and storage failure",["storageFault","scopeSwitching","runPromise","rolloverId","rolloverRecovering","queueStartEditing","scheduledSendActive"].every(k=>!resumeFn({...pausedFixture,[k]:true}).enabled));
  {
    const source=extract(content,"  function getNativeStopButton(","  function getStreamingIndicator(");
    const form={contains:n=>n===button||n===trailing},trailing={};
    let current=true,visible=true,disabled=false,owned=false,inForm=true,inTrailing=true,voice=false,label="Stop",native=true;
    const button={dataset:{},get disabled(){return disabled;},getAttribute:k=>k==="aria-label"?label:k==="title"&&voice?"Stop voice":null,
      closest:s=>s==="form"?(inForm?form:null):s==="[data-composer-trailing-controls]"?(inTrailing?trailing:null):null,
      getBoundingClientRect:()=>({top:1})};
    const ctx={document:{querySelectorAll:s=>s==="button[aria-label='Stop']"&&label==="Stop"?[button]:[]},isCurrentResponseElement:()=>current,isTerminalWorkElement:()=>false,
      isVisible:()=>visible,isCqsUi:()=>owned,getComposerInput:()=>native?{closest:()=>form}:null};
    const get=new Function(...Object.keys(ctx),source+";return getNativeStopButton;")(...Object.values(ctx));
    check("0st.json plain Stop recognized in active native trailing composer",get()===button);
    inForm=false;check("foreign Stop excluded",!get());inForm=true;
    inTrailing=false;check("Stop outside trailing controls excluded",!get());inTrailing=true;
    owned=true;check("extension Stop excluded",!get());owned=false;
    voice=true;check("audio Stop excluded",!get());voice=false;
    disabled=true;check("disabled Stop excluded",!get());disabled=false;
    visible=false;check("hidden Stop excluded",!get());visible=true;
    native=false;check("no current composer blocks plain Stop",!get());native=true;
    current=false;check("unrelated response Stop excluded",!get());
  }
  check("resume rendered in both preview and manager",content.includes('const continueBtns = [bar, manager]')&&extract(content,"  function ensurePreviewBar(","  function placePreviewBar(").includes('data-cqs-action="continue"'));
  check("lease-induced stop is reported as error",content.includes('reportQueueStopped();')&&content.includes('captureQueueDiagnostic("queue-stop", failure, "run-stop")'));
  check("manager has separately scrollable settings and list",content.includes('class="cqs-manager-body"')&&load("content.css").includes("#cqs-manager .cqs-manager-body"));
  check("old message defaults to one repeat",(()=>{restore({queue:[{text:"old",status:"pending"}]});return state.queue[0].repeatRemaining===1})());
  check("repeat survives restore without expansion",(()=>{restore({queue:[{id:"r",text:"continue",repeatRemaining:100,status:"pending"}]});return state.queue.length===1&&state.queue[0].repeatRemaining===100})());
  check("invalid repeat values default or clamp safely",[null,undefined,"100",NaN,0,-1,1.5].every(x=>repeats.normalizeRepeatRemaining(x)===1)&&repeats.normalizeRepeatRemaining(1001)===1000);
  const loop=[{id:"r",text:"continue",repeatRemaining:100,status:"awaiting-response",submission:{}},{id:"next",text:"next"}];
  check("repeat counts logical sends, not rows",repeats.queueRemainingSends(loop)===101&&loop.length===2);
  repeats.consumeCompletedRepeat(loop,"r");
  check("completion decrements exactly one and resets submission",loop.length===2&&loop[0].repeatRemaining===99&&loop[0].status==="pending"&&loop[0].submission===null);
  for(let i=0;i<99;i++)repeats.consumeCompletedRepeat(loop,"r");
  check("all 100 repetitions finish before next row",loop.length===1&&loop[0].id==="next");
  check("missing row cannot consume another repeat",!repeats.consumeCompletedRepeat(loop,"r")&&loop.length===1);
  const one=[{id:"h",kind:"rollover",repeatRemaining:100}];
  check("automatic handoff is always one-shot",repeats.queueRemainingSends(one)===1&&repeats.consumeCompletedRepeat(one,"h")&&one.length===0);
  const repeatPlan=rollover.planRollover({...savedRollover,queue:[{id:"head",text:"continue",repeatRemaining:100,status:"awaiting-response"},{id:"other",text:"later",repeatRemaining:4,status:"pending"}]},"fixture","draft-tab:12");
  check("rollover retains one ambiguous attempt and transfers unsent repeats",repeatPlan.source.queue[0].repeatRemaining===1&&repeatPlan.source.queue[0].status==="uncertain"&&repeatPlan.target.queue[0].repeatRemaining===1&&repeatPlan.target.queue[1].repeatRemaining===99&&repeatPlan.target.queue[1].id!=="head"&&repeatPlan.target.queue[2].repeatRemaining===4);
  const serializer=new Function("state","location","safeFailureCode","normalizeRepeatRemaining",extract(content,"  function serializeQueueState(","  function storageSet(")+";return serializeQueueState;")({}, {pathname:"/c/fixture"},v=>v||"",repeats.normalizeRepeatRemaining);
  check("durable repeat field round trips",serializer({queue:[{id:"r",text:"continue",repeatRemaining:100}]},"conversation:fixture").queue[0].repeatRemaining===100);
  check("repeat edit controls require trusted interaction and save without explicit Save",content.includes('if (!event.isTrusted) return;\n      const input=event.target.closest("[data-cqs-repeat-input]")')&&content.includes('await changeItemRepeat(getItemIdFromAction(actionEl)')&&content.includes('type:"CQS_QUEUE_LEASE_SAVE",scopeKey:scope,token:state.leaseToken,snapshot:serializeQueueState(state,scope)'));
  check("completion persists decrement before next attempt",content.includes('consumeCompletedRepeat(state.queue,current.id);')&&content.includes('if (!(await storageSet(state))) throw new Error("Completed repetition could not be saved; queue paused")'));
  const projectId="g-p-0123456789abcdef0123456789abcdef";
  const transferJournal={id:"t",scope:"conversation:abcdefgh",project:projectId+"-old-name",sourcePath:"/g/"+projectId+"-old-name/c/abcdefgh",createdAt:Date.now(),navigationIntent:true};
  check("project draft verifies stable ID across slug changes",rollover.isVerifiedProjectDraft("/g/"+projectId+"-new-name/project",transferJournal.project));
  check("project draft verifies stable ID without slug",rollover.isVerifiedProjectDraft("/g/"+projectId+"/project",transferJournal.project));
  check("similar project prefix is not trusted",!rollover.isVerifiedProjectDraft("/g/"+projectId.slice(0,-1)+"0/project",transferJournal.project));
  check("existing conversation never treated as blank project draft",!rollover.isVerifiedProjectDraft("/g/"+projectId+"/c/abcdefgh",transferJournal.project));
  check("fallback route derived only from recorded source",rollover.rolloverProjectPath(transferJournal)==="/g/"+projectId+"-old-name/project");
  check("invalid journal cannot redirect",!rollover.rolloverProjectPath({...transferJournal,sourcePath:"/c/abcdefgh"}));
  check("native navigation generic home can recover into original project",rollover.canFallbackToProject(transferJournal,"/"));
  check("same project intermediate route can recover",rollover.canFallbackToProject(transferJournal,"/g/"+projectId+"/new"));
  check("other project or existing conversation cannot redirect automatically",!rollover.canFallbackToProject(transferJournal,"/g/g-p-other/project")&&!rollover.canFallbackToProject(transferJournal,"/g/"+projectId+"/c/abcdefgh"));
  check("fallback is once only and legacy journal requires explicit recovery",!rollover.canFallbackToProject({...transferJournal,fallbackAt:Date.now()},"/")&&!rollover.canFallbackToProject({...transferJournal,navigationIntent:false},"/"));
  check("old durable journal can still recover automatically",rollover.validRolloverJournal({...transferJournal,createdAt:Date.now()-700000})&&rollover.canFallbackToProject({...transferJournal,createdAt:Date.now()-700000},"/"));

  check("identical handoff-only draft does not block transfer",rollover.compatibleRolloverDraft({queue:[],newConversationMessage:"handoff"},savedRollover));
  check("conflicting draft configuration or pending queue cannot be overwritten",!rollover.compatibleRolloverDraft({newConversationMessage:"different"},savedRollover)&&!rollover.compatibleRolloverDraft({queue:[{text:"keep"}]},savedRollover)&&!rollover.compatibleRolloverDraft({rolloverDraft:{id:"prior"}},savedRollover));
  const configuredPlan=rollover.planRollover({...savedRollover,queueStartAt:123456,queue:Array.from({length:50},(_,i)=>({id:"q"+i,text:"message "+i,status:"pending",repeatRemaining:7}))},"fixture","draft-tab:12");
  check("rollover keeps handoff settings and all 350 unsent repeats above default limit",configuredPlan.target.newConversationMessage==="handoff"&&configuredPlan.target.queueStartAt===123456&&configuredPlan.target.queue.length===51&&repeats.queueRemainingSends(configuredPlan.target.queue)===351&&configuredPlan.source.queue.length===0);
  const carriedSource={...savedRollover,rolloverId:"t",failureCode:"conversation-length-limit",queue:[{id:"q",text:"tiếp",status:"uncertain",repeatRemaining:903}]};
  const carried=rollover.carriedRolloverDraftMatches;
  check("native carried rejected message is recoverable only from verified journal and source",carried(carriedSource,transferJournal,"/","tiếp")&&carried(carriedSource,transferJournal,"/g/"+projectId+"/project","tiếp")&&!carried(carriedSource,transferJournal,"/","other")&&!carried(carriedSource,transferJournal,transferJournal.sourcePath,"tiếp")&&!carried(carriedSource,transferJournal,"/g/g-p-other/project","tiếp")&&!carried({...carriedSource,rolloverId:"other"},transferJournal,"/","tiếp"));
  check("durable source proof survives hidden tab expiry",carried(carriedSource,{...transferJournal,createdAt:Date.now()-3600000},"/","tiếp"));
  const carriedPlan=rollover.planRollover(carriedSource,"t","draft-tab:12");
  check("configured handoff goes first while all original repetitions are accounted for",carriedPlan.target.queue[0].text==="handoff"&&carriedPlan.target.queue[0].kind==="rollover"&&carriedPlan.target.queue[1].repeatRemaining===902&&carriedPlan.source.queue[0].repeatRemaining===1);
  const acceptedCode=extract(content,"  function acceptedPromptTextMatches(","  function makeSubmissionSnapshot(");
  const firstHandoff={id:"rollover-t",kind:"rollover",status:"prepared",text:"start handoff",submission:{prepared:true,scopeKey:"draft-tab:12",path:"/g/"+projectId+"/project",userKeyBefore:"",userCountBefore:0}};
  function acceptedHandoffFixture({path="/g/"+projectId+"/c/ijklmnop",body="start handoff",count=1,draft=""}={}) {
    const user={querySelector:()=>({innerText:body,textContent:body}),closest:()=>({}),getAttribute:()=>null,innerText:"wrapper actions"};
    return new Function("location","getConversationTurns","getLatestUserTurn","getTurnIdentity","getComposerText","normalizeText","getScopeKeyForLocation","isDraftScope","isConversationScope",rolloverHelpers+acceptedCode+";return {rolloverFirstPrompt,preparedSubmissionAccepted};")({pathname:path},()=>Array.from({length:count},()=>({role:"user",node:user})),()=>user,()=>"user:virtual:2:aa:10:bb",()=>draft,v=>String(v||"").replace(/\s+/g," ").trim(),()=>"conversation:ijklmnop",s=>s.startsWith("draft-tab:"),s=>s.startsWith("conversation:"));
  }
  check("manually submitted first handoff is accepted in migrated conversation",acceptedHandoffFixture().preparedSubmissionAccepted(firstHandoff));
  check("uncertain first handoff reconciles without replay only with positive evidence",acceptedHandoffFixture().preparedSubmissionAccepted({...firstHandoff,status:"uncertain"})&&!acceptedHandoffFixture({body:"other"}).preparedSubmissionAccepted({...firstHandoff,status:"uncertain"}));
  check("first handoff recovery rejects unrelated project, nonempty draft and additional user turns",!acceptedHandoffFixture({path:"/g/g-p-other/c/ijklmnop"}).rolloverFirstPrompt(firstHandoff)&&!acceptedHandoffFixture({draft:"other"}).rolloverFirstPrompt(firstHandoff)&&!acceptedHandoffFixture({count:2}).rolloverFirstPrompt(firstHandoff));
  restore({queue:[{...firstHandoff,status:"uncertain"}]});
  check("uncertain handoff retains provenance without becoming replayable",state.queue[0].status==="uncertain"&&state.queue[0].submission.prepared===true&&state.pausedReason==="error");
  const longPlan=rollover.planRollover({...carriedSource,queue:[{id:"a",text:"tiếp",status:"pending",repeatRemaining:980},{id:"b",text:"later",status:"pending",repeatRemaining:1}]},"t","draft-tab:12");
  check("handoff is first and preserves 981 remaining sends",longPlan.target.queue[0].text==="handoff"&&longPlan.target.queue[0].kind==="rollover"&&repeats.queueRemainingSends(longPlan.target.queue)===982);
  const infiniteRow={id:"infinite",text:"continue",repeatRemaining:"unlimited",status:"awaiting-response",submission:{}};
  const infiniteQueue=[{...infiniteRow},{id:"later",text:"later",repeatRemaining:2}];
  for(let i=0;i<10005;i++) repeats.consumeCompletedRepeat(infiniteQueue,"infinite");
  check("Unlimited never decrements or advances to following rows",infiniteQueue.length===2&&infiniteQueue[0].repeatRemaining==="unlimited"&&infiniteQueue[0].status==="pending"&&infiniteQueue[0].submission===null&&repeats.queueRemainingSends(infiniteQueue)===Infinity);
  const durableInfinite=JSON.parse(JSON.stringify(serializer({queue:[infiniteRow]},"conversation:abcdefgh")));
  restore(durableInfinite);
  check("Unlimited round trips through JSON and restore",state.queue[0].repeatRemaining==="unlimited"&&durableInfinite.queue[0].repeatRemaining==="unlimited");
  const infinitePlan=rollover.planRollover({...carriedSource,queue:[infiniteRow,{id:"later",text:"later",repeatRemaining:2,status:"pending"}]},"t","draft-tab:12");
  check("rollover preserves Unlimited and inserts one-shot handoff first",infinitePlan.source.queue[0].repeatRemaining===1&&infinitePlan.target.queue[0].kind==="rollover"&&infinitePlan.target.queue[0].repeatRemaining===1&&infinitePlan.target.queue[1].repeatRemaining==="unlimited"&&infinitePlan.target.queue[2].repeatRemaining===2);
  check("handoff cannot become Unlimited",repeats.queueRemainingSends([{...infiniteRow,kind:"rollover"}])===1&&serializer({queue:[{...infiniteRow,kind:"rollover"}]},"conversation:abcdefgh").queue[0].repeatRemaining===1);
  check("response watchdog bounds each attempt, not total queue duration",content.includes("now-Number(submission.submittedAt)>=1800000")&&content.includes("responseWatchdogDue(submission)")&&content.includes("await waitUntilReadyBeforeSend(15000)"));
  const clickedAt=transferJournal.createdAt+100;
  check("recent native click can return a blank allocated same-project chat to project draft",rollover.canRecoverBlankRolloverRoute(transferJournal,"/g/"+projectId+"/c/ijklmnop",clickedAt,clickedAt+1000));
  check("fallback after long suspension is allowed only for a verified navigation intent and project",!rollover.canRecoverBlankRolloverRoute(transferJournal,transferJournal.sourcePath,clickedAt,clickedAt+1000)&&!rollover.canRecoverBlankRolloverRoute(transferJournal,"/g/g-p-other/c/ijklmnop",clickedAt,clickedAt+1000)&&rollover.canRecoverBlankRolloverRoute(transferJournal,"/g/"+projectId+"/c/ijklmnop",clickedAt,clickedAt+86400000)&&!rollover.canRecoverBlankRolloverRoute(transferJournal,"/g/"+projectId+"/c/ijklmnop",0,clickedAt+1000));
  const durableMarker={...transferJournal,acceptedUserKey:"user:id:accepted:8:fixture"};
  const staged=serializer({queue:[{id:"r",text:"continue",repeatRemaining:100}],newConversationMessage:"handoff",rolloverDraft:durableMarker},"draft-tab:12");
  check("draft recovery marker and configuration survive serialization",staged.rolloverDraft.id===durableMarker.id&&staged.newConversationMessage==="handoff"&&staged.queue[0].repeatRemaining===100&&serializer(staged,"conversation:ijklmnop").rolloverDraft===null);
  restore(staged);
  check("restore retains global queue limit and staged continuation settings",state.maxQueue===36&&state.newConversationMessage==="handoff"&&state.rolloverDraft.id===durableMarker.id);
  const markerCode=extract(content,"  function rolloverDraftMatchesConversation(","  function rememberRolloverAcceptance(");
  const matchMarker=(key,path="/g/"+projectId+"/c/ijklmnop",count=1)=>new Function("validRolloverJournal","sameProject","projectFromConversationPath","location","getConversationTurns","getTurnIdentity",markerCode+";return rolloverDraftMatchesConversation;")(rollover.validRolloverJournal,(a,b)=>a===b,()=>path.includes(projectId)?transferJournal.project:"other",{pathname:path},()=>Array.from({length:count},()=>({role:"user",node:{}})),()=>key)(durableMarker);
  check("reload adoption needs exact stable accepted user identity and same project",matchMarker(durableMarker.acceptedUserKey)&&!matchMarker("user:id:other:8:fixture")&&!matchMarker(durableMarker.acceptedUserKey,"/g/g-p-other/c/ijklmnop")&&!matchMarker(durableMarker.acceptedUserKey,undefined,2));
  check("pending journal keeps empty destination queue bar visible",content.includes("|| transferPending;")&&content.includes('data-cqs-action="recover-rollover"'));
  check("pending transfer blocks auto-run and input across every scope",content.includes("state.rolloverJournal?.id || state.userStopped")&&content.includes("&& !state.rolloverJournal?.id")&&content.includes("const draftRouteBecameConversation = !state.rolloverJournal?.id"));
  check("recovery action rereads source journal and preserves nonempty target",content.includes("source.rolloverId!==journal.id")&&content.includes("This draft already has queue data."));
  restore({queue:[{id:"prepared",text:"handoff",status:"prepared",submission:{prepared:true,scopeKey:"draft-tab:1"}}]});
  check("pre-click marker survives restore without becoming ambiguous",state.queue[0].status==="prepared"&&state.queue[0].submission.prepared===true);
  restore({queue:[{id:"bad",text:"handoff",status:"prepared"}]});
  check("unproven prepared marker is not trusted",state.queue[0].status==="pending");
  const preparedCode=extract(content,"  function preparedViewMatches(","  function makeSubmissionSnapshot(");
  const ps={scopeKey:"conversation:abcdefgh",path:"/g/g-p-test/c/abcdefgh",userKeyBefore:"old",assistantSignatureBefore:"assistant",prepared:true};
  const pi={status:"prepared",text:"handoff",submission:ps};
  function preparedFixture({draft="handoff",scope=ps.scopeKey,path=ps.path,key="old",sig="assistant",body="handoff",accepted=true}={}) {
    const user={closest:()=>accepted?{}:null,getAttribute:()=>null,querySelector:selector=>selector==="[data-message-id]"?null:{innerText:body}};
    return new Function("getScopeKeyForLocation","location","getTurnIdentity","getLatestUserTurn","getLastAssistantSignature","normalizeText","getComposerText","isDraftScope","isConversationScope","sameProject","projectSegment","projectFromConversationPath","composerTextMatches",preparedCode+";return {preparedViewMatches,ownsPreparedComposer,preparedSubmissionAccepted};")(()=>scope,{pathname:path},()=>key,()=>user,()=>sig,v=>String(v||"").trim(),()=>draft,v=>v.startsWith("draft-tab:"),v=>v.startsWith("conversation:"),(a,b)=>a&&a===b,()=> "g-p-test",()=> "g-p-test",v=>String(v||"").trim()===String(draft||"").trim());
  }
  check("only exact persisted prepared draft is owned",preparedFixture().ownsPreparedComposer(pi)&&!preparedFixture({draft:"user draft"}).ownsPreparedComposer(pi)&&!preparedFixture().ownsPreparedComposer({...pi,status:"pending"}));
  check("changed path or turn prevents prepared send",!preparedFixture({path:"/c/another"}).ownsPreparedComposer(pi)&&!preparedFixture({key:"new"}).ownsPreparedComposer(pi));
  const virtualPrepared={...pi,submission:{...ps,assistantSignatureBefore:"assistant:virtual:24:abc123:40:abcdef"}};
  const remountedSignature="assistant:virtual:24:abc123:45:fedcba";
  check("prepared native turn survives rendering changes with exact draft",preparedFixture({sig:remountedSignature}).ownsPreparedComposer(virtualPrepared));
  check("prepared render recovery rejects different native turn or user",!preparedFixture({sig:"assistant:virtual:24:123abc:45:fedcba"}).ownsPreparedComposer(virtualPrepared)&&!preparedFixture({sig:remountedSignature,key:"new"}).ownsPreparedComposer(virtualPrepared));
  check("prepared render recovery rejects changed draft and scope",!preparedFixture({sig:remountedSignature,draft:"user draft"}).ownsPreparedComposer(virtualPrepared)&&!preparedFixture({sig:remountedSignature,scope:"conversation:other"}).ownsPreparedComposer(virtualPrepared));
  check("cleared draft can recover only with same native turn under explicit relaxed comparison",!preparedFixture({sig:remountedSignature,draft:""}).preparedViewMatches(virtualPrepared)&&preparedFixture({sig:remountedSignature,draft:""}).preparedViewMatches(virtualPrepared,true));
  const weakPrepared={...pi,submission:{...ps,assistantSignatureBefore:"assistant:text:24:abc123:40:abcdef"}};
  check("weak text fingerprint cannot authorize changed assistant view",!preparedFixture({sig:"assistant:text:24:abc123:45:fedcba"}).ownsPreparedComposer(weakPrepared));
  check("manual send reconciles only new accepted matching prompt",preparedFixture({draft:"",key:"new"}).preparedSubmissionAccepted(pi)&&!preparedFixture({draft:"",key:"old"}).preparedSubmissionAccepted(pi)&&!preparedFixture({draft:"",key:"new",body:"other"}).preparedSubmissionAccepted(pi)&&!preparedFixture({draft:"",key:"new",accepted:false}).preparedSubmissionAccepted(pi));
  const staleCode=extract(content,"  function preparedViewMatches(","  function makeSubmissionSnapshot(");
  const staleItem={...pi,submission:{...ps,userKeyBefore:"user:virtual:10:abcdef:5:abcdef"}};
  function staleFixture({draft="",key="user:virtual:10:123abc:5:abcdef",scope=ps.scopeKey,path=ps.path,ready=true,body="other"}={}) {
    const user={closest:()=>({}),getAttribute:()=>null,querySelector:()=>({innerText:body})};
    return new Function("getScopeKeyForLocation","location","getTurnIdentity","getLatestUserTurn","getLastAssistantSignature","normalizeText","getComposerText","isDraftScope","isConversationScope","sameProject","projectSegment","projectFromConversationPath","getComposerInput","isConversationReadyToSubmit","composerTextMatches",staleCode+";return {preparedRetryNeedsReview,preparedRetryCanRebase,preparedSubmissionAccepted};")(()=>scope,{pathname:path},()=>key,()=>user,()=>"new assistant",v=>String(v||"").trim(),()=>draft,()=>false,()=>true,()=>false,()=>"",()=>"",()=>({}),()=>ready,v=>String(v||"").trim()===String(draft||"").trim());
  }
  check("stale empty prepared draft can be reviewed on explicit Retry",staleFixture().preparedRetryCanRebase(staleItem));
  check("stale matching filled draft can be reviewed",staleFixture({draft:"handoff"}).preparedRetryCanRebase(staleItem));
  check("stale retry rejects unrelated draft, changed scope, path and busy page",!staleFixture({draft:"foreign"}).preparedRetryCanRebase(staleItem)&&!staleFixture({scope:"conversation:other"}).preparedRetryCanRebase(staleItem)&&!staleFixture({path:"/c/other"}).preparedRetryCanRebase(staleItem)&&!staleFixture({ready:false}).preparedRetryCanRebase(staleItem));
  check("manual accepted matching prompt takes precedence over stale retry",staleFixture({body:"handoff"}).preparedSubmissionAccepted(staleItem)&&!staleFixture({body:"handoff"}).preparedRetryNeedsReview(staleItem));
  check("same native user prompt with changed text hash is not a new submission",!staleFixture({body:"handoff",key:"user:virtual:10:abcdef:6:123abc"}).preparedSubmissionAccepted(staleItem));
  const busyCode=extract(content,"  function rolloverSourceBusy(","  function navigateConversationRollover(");
  const terminal={button:{},node:{closest:()=>({})}};
  function sourceBusy(stop,stream,dictation,busy,notice){return new Function("getNativeStopButton","getStreamingIndicator","getActiveDictationControl","getTranscriptionIndicator","hasBusyEvidence",busyCode+";return rolloverSourceBusy;")(()=>stop,()=>stream,()=>dictation,()=>false,()=>busy)(notice)}
  check("native terminal alert supersedes stale work marker",!sourceBusy(false,false,false,true,terminal));
  check("real stop streaming or dictation still blocks rollover",sourceBusy(true,false,false,true,terminal)&&sourceBusy(false,true,false,true,terminal)&&sourceBusy(false,false,true,true,terminal));
  check("text-only warning does not bypass work blocker",sourceBusy(false,false,false,true,{node:terminal.node}));
  check("paused length-limit rollover is retried automatically",content.includes('canAutoStartLengthRollover(state,notice)')&&content.includes("state.rolloverRetryAt=Date.now()+10000"));
  {
    const predicates=extract(content,"  function canRetryRolloverNavigation(","  async function checkRolloverRecovery(");
    const planSource=extract(content,"  function interruptedExecutionReceipt(","  // Identical handoff-only draft settings");
    const helpers=new Function("normalizeRepeatRemaining","composeRolloverMessage","rolloverBindingMatches",planSource+predicates+";return {hasUntransferredRolloverWork,planRollover,canAutoStartLengthRollover,canRetryRolloverNavigation};")(repeats.normalizeRepeatRemaining,v=>v.newConversationMessage,()=>true);
    const warning={node:{},button:null};
    const scope="conversation:abcdefgh",target="draft-tab:12",journal={id:"test",scope,cleanProjectRoute:true};
    const value={scopeKey:scope,rolloverId:"test",rolloverJournal:journal,rolloverNavigationAt:0,rolloverNavigationAttempts:0,pausedReason:"error",newConversationMessage:"Start",queue:[{id:"q",text:"tiếp",status:"waiting",repeatRemaining:"unlimited"}]};
    check("text-only native limit allows verified clean journal navigation",helpers.canRetryRolloverNavigation(value,warning,10000));
    check("legacy route also navigates in same tab without native button",helpers.canRetryRolloverNavigation({...value,rolloverJournal:{...journal,cleanProjectRoute:false}},warning,10000));
    check("durable clean-route journal survives vanished native notice; mismatched ID blocks retry",helpers.canRetryRolloverNavigation(value,null,10000)&&!helpers.canRetryRolloverNavigation({...value,rolloverId:"different"},warning,10000));
    check("navigation retry retains cooldown and attempt budget",!helpers.canRetryRolloverNavigation({...value,rolloverNavigationAt:8000},warning,10000)&&!helpers.canRetryRolloverNavigation({...value,rolloverNavigationAttempts:3},warning,10000));
    const idle={...value,rolloverId:"",rolloverJournal:null,pausedReason:""};
    check("idle or error-paused queue responds to context limit without waiting on response monitor",helpers.canAutoStartLengthRollover(idle,warning,10000)&&helpers.canAutoStartLengthRollover({...idle,pausedReason:"error"},warning,10000));
    check("manual Stop, Auto Stop, future scheduling and active journal suppress automatic rollover",!helpers.canAutoStartLengthRollover({...idle,userStopped:true},warning,10000)&&!helpers.canAutoStartLengthRollover({...idle,pausedReason:"stopped"},warning,10000)&&!helpers.canAutoStartLengthRollover({...idle,pausedReason:"condition-met"},warning,10000)&&!helpers.canAutoStartLengthRollover({...idle,queueStartAt:20000},warning,10000)&&!helpers.canAutoStartLengthRollover(value,warning,10000));
    const result=helpers.planRollover(value,"test",target,journal);
    check("pending unlimited queue survives transfer and source stores committed receipt",result.source.queue.length===0&&result.source.rolloverTransfer.movedCount===1&&result.source.rolloverTransfer.targetScope===target&&result.target.queue[1].repeatRemaining==="unlimited"&&result.target.rolloverTransfer===null);
    check("empty source cannot invent a new Start prompt from stale journal",!helpers.planRollover({...value,queue:[]},"test",target,journal));
    const uncertain={...value,queue:[{id:"q",text:"tiếp",status:"awaiting-response",repeatRemaining:"unlimited",submission:{acceptedUserKey:"user:id:fixture"}}]};
    const moved=helpers.planRollover(uncertain,"test",target,journal);
    check("ambiguous attempt stays in source while unlimited future repetitions move",moved.source.queue[0].status==="uncertain"&&moved.source.queue[0].repeatRemaining===1&&moved.target.queue[1].repeatRemaining==="unlimited");
    check("retained receipt cannot spawn another continuation",!helpers.hasUntransferredRolloverWork(moved.source)&&!helpers.canAutoStartLengthRollover(moved.source,warning,10000)&&!helpers.planRollover({...moved.source,rolloverId:"again"},"again",target));
    check("newly added genuine work can still be transferred",helpers.hasUntransferredRolloverWork({...moved.source,queue:[...moved.source.queue,{id:"new",status:"pending",repeatRemaining:1}]}));
    const serialize=new Function("state","location","safeFailureCode","normalizeRepeatRemaining",extract(content,"  function serializeQueueState(","  function storageSet(")+";return serializeQueueState;")({}, {pathname:"/g/g-p-test/c/abcdefgh"},v=>v||"",repeats.normalizeRepeatRemaining);
    const sourceSnapshot=JSON.parse(JSON.stringify(serialize(moved.source,scope)));
    const restored={};
    const restoreSource=new Function("state","uid","safeFailureCode","normalizeRepeatRemaining",extract(content,"  function applySavedQueueState(","  async function refreshQueueLimit(")+";return applySavedQueueState;")(restored,()=>"id",v=>v||"",repeats.normalizeRepeatRemaining);
    restoreSource(sourceSnapshot);
    check("committed transfer receipt persists across reload",restored.rolloverTransfer.id==="test"&&restored.rolloverTransfer.movedCount===1&&!helpers.hasUntransferredRolloverWork(restored));
    const monitorCode=extract(content,"  function responseMonitorTick(","  const ERROR_RETRY_LABEL");
    const monitor={initialized:true,path:"/g/g-p-test/c/abcdefgh",lastUserKey:"u",lastUserTurnOrder:1,seenUserKeys:new Set(["u"]),seenUserTurnOrders:new Set([1]),active:true,pendingUser:true,activitySeen:false,assistantSeen:true,stableIdleTicks:0};
    let busy=false,notifications=0;
    const env={state:{responseMonitor:monitor},getConversationTailGap:()=>null,location:{pathname:monitor.path},getConversationTurns:()=>[{role:"user",node:{}}],getTurnIdentity:()=>"u",getTurnOrder:()=>1,getConversationCounts:()=>({user:1,assistant:7}),isConversationViewCurrent:()=>true,getLastAssistantSignature:()=>"sig",findConversationLimitNotice:()=>warning,rolloverSourceBusy:()=>busy,getLatestAssistantTurn:()=>null,hasBusyEvidence:()=>busy,getAssistantCompletionControl:()=>null,isComposerReadyForQueue:()=>false,notifyResponseCompleted:()=>{notifications++;}};
    const tick=new Function(...Object.keys(env),monitorCode+";return responseMonitorTick;")(...Object.values(env));
    busy=true;tick();check("real activity still keeps response monitor waiting",monitor.active&&monitor.pendingUser);
    busy=false;tick();check("terminal context limit clears stale waiting without completion notification",!monitor.active&&!monitor.pendingUser&&notifications===0);
    check("transfer receipt recorded in atomic source-target commit",content.includes("[getScopedStorageKey(journal.scope)]:plan.source")&&content.includes("[getScopedStorageKey(targetScope)]:plan.target"));
  }
  {
    // nc2.json / nc3.json: accepted bootstrap execute, terminal native
    // length warning, no active generation, one unlimited ordinary row.
    const src=extract(content,"  function interruptedExecutionReceipt(","  // Identical handoff-only draft settings");
    const predicates=extract(content,"  function canRetryRolloverNavigation(","  async function checkRolloverRecovery(");
    const bgHelpers=extract(bg,"  function interruptedExecutionReceipt(","  function openRolloverCleanTab(");
    const validator=new Function(bgHelpers+";return rolloverSourceHandoffAllowed;")();
    const f=new Function("normalizeRepeatRemaining","composeRolloverMessage","rolloverBindingMatches",src+predicates+";return {interruptedExecutionReceipt,rolloverSourceHandoffAllowed,interruptedExecutionSourceVerified,planRollover,canAutoStartLengthRollover,hasUntransferredRolloverWork};")(repeats.normalizeRepeatRemaining,v=>v.newConversationMessage,()=>true);
    const scope="conversation:abcdefgh",path="/g/g-p-test/c/abcdefgh",target="draft-tab:12";
    const head={id:"rollover-old-execute",kind:"rollover",bootstrapPhase:"execute",text:"hãy thực hiện",repeatRemaining:1,status:"awaiting-response",submission:{scopeKey:scope,path,acceptedUserKey:"user:id:execution:13:abcd",prepared:false},bootstrapReceipt:{scope,path,userKey:"user:id:ack:42:beef"}};
    const tail={id:"q",text:"tiếp",kind:"",status:"pending",submission:null,repeatRemaining:"unlimited"};
    const idle={scopeKey:scope,newConversationMessage:"Start",autoStopEnabled:true,pausedReason:"error",lastFailureCode:"conversation-length-limit",queue:[head,tail]};
    const receipt=f.interruptedExecutionReceipt(idle);
    const journal={id:"fresh",scope,sourcePath:path,interruptedExecution:receipt};
    const saved={...idle,rolloverId:journal.id};
    const notice={node:{},button:null};
    check("accepted execute with ordinary queue can retry terminal context limit",Boolean(receipt)&&f.canAutoStartLengthRollover(idle,notice,10000));
    check("same proof validates in content and background",f.rolloverSourceHandoffAllowed(saved,journal)&&validator(saved,journal));
    check("execute cannot transfer without durable exact proof",!f.planRollover(saved,journal.id,target,{...journal,interruptedExecution:null})&&!validator(saved,{...journal,interruptedExecution:null}));
    check("wrong proof identity or source path rejected",!f.planRollover(saved,journal.id,target,{...journal,interruptedExecution:{...receipt,userKey:"other"}})&&!validator(saved,{...journal,sourcePath:"/c/different"}));
    const plan=f.planRollover(saved,journal.id,target,journal);
    check("interrupted execution retained only in old chat, not copied into new queue",plan.source.queue.length===1&&plan.source.queue[0].id===head.id&&plan.source.queue[0].status==="uncertain"&&plan.source.queue[0].submission===head.submission&&plan.target.queue.length===2&&plan.target.queue[0].id==="rollover-fresh"&&plan.target.queue[0].text==="Start"&&plan.target.queue[1].id===tail.id&&plan.target.queue[1].repeatRemaining==="unlimited"&&plan.target.autoStopEnabled===true);
    check("old interrupted receipt cannot create another transfer",!f.hasUntransferredRolloverWork(plan.source)&&!f.canAutoStartLengthRollover(plan.source,notice,10000));
    const wrong=[{...head,bootstrapPhase:"ack"},{...head,status:"prepared"},{...head,submission:{...head.submission,acceptedUserKey:""}},{...head,submission:{...head.submission,path:"/c/different"}},{...head,bootstrapReceipt:null},{...head,bootstrapReceipt:{...head.bootstrapReceipt,userKey:head.submission.acceptedUserKey}}];
    check("unaccepted, foreign, or record-only bootstrap stays blocked",wrong.every(row=>!f.interruptedExecutionReceipt({...idle,queue:[row,tail]})));
    check("no tail, multiple handoffs, or ambiguous tail stays blocked",!f.interruptedExecutionReceipt({...idle,queue:[head]})&&!f.interruptedExecutionReceipt({...idle,queue:[head,head,tail]})&&!f.interruptedExecutionReceipt({...idle,queue:[head,{...tail,status:"uncertain"}]}));
    check("manual stop and Auto Stop retain precedence",!f.canAutoStartLengthRollover({...idle,userStopped:true},notice,10000)&&!f.canAutoStartLengthRollover({...idle,pausedReason:"condition-met"},notice,10000));
    const save=new Function("state","location","safeFailureCode","normalizeRepeatRemaining",extract(content,"  function serializeQueueState(","  function storageSet(")+";return serializeQueueState;")({}, {pathname:path},v=>v||"",repeats.normalizeRepeatRemaining);
    const restored={};
    new Function("state","uid","safeFailureCode","normalizeRepeatRemaining",extract(content,"  function applySavedQueueState(","  async function refreshQueueLimit(")+";return applySavedQueueState;")(restored,()=>"id",v=>v||"",repeats.normalizeRepeatRemaining)(JSON.parse(JSON.stringify(save(saved,scope))));
    restored.scopeKey=scope;
    check("existing v0.9.67 accepted execute survives reload and can recover",f.rolloverSourceHandoffAllowed(restored,journal)&&f.planRollover(restored,journal.id,target,journal)?.target.queue[1].repeatRemaining==="unlimited");
    // cannotrety_(1).json: valid accepted execution receipt, two reloads,
    // current native length alert, but DOM renders a different user prompt.
    const evidence={currentView:true,liveKey:"",nativeLengthAlert:true,busy:false,draft:false,latestAssistant:false};
    const verify=(v=idle,r=receipt,e=evidence,s=scope,p=path)=>f.interruptedExecutionSourceVerified(v,r,s,p,e);
    check("terminal native alert recovers accepted execute despite stale DOM",verify());
    check("exact live acceptance still works",verify(idle,receipt,{...evidence,liveKey:receipt.userKey,nativeLengthAlert:false}));
    check("fallback requires native alert, current idle view, empty draft and no visible latest assistant",[
      {nativeLengthAlert:false},{currentView:false},{busy:true},{draft:true},{latestAssistant:true}
    ].every(change=>!verify(idle,receipt,{...evidence,...change})));
    check("fallback rejects wrong source, forged receipt, missing terminal failure or pending transfer",!verify(idle,receipt,evidence,scope,"/c/other")
      &&!verify(idle,{...receipt,userKey:"other"})&&!verify({...idle,lastFailureCode:"queue-error"})
      &&!verify({...idle,rolloverDraft:{id:"pending"}}));
    check("live source revalidates accepted receipt before journal creation",content.includes("interruptedExecutionSourceVerified(state,execution,scope,location.pathname")&&content.includes("!executionStillVerified()"));
  }
  {
    // Stalled rollover must start a fresh round every 60 seconds without
    // replaying accepted execution or creating a second transfer journal.
    const src=extract(content,"  const ROLLOVER_WATCHDOG_MS=","  function tickRolloverWatchdog(");
    const route=" /g/g-p-test/c/abcdefgh".trim(),scope="conversation:abcdefgh",draft="draft-tab:12";
    const helpers=new Function("validRolloverJournal","isVerifiedProjectDraft","isDraftScope","hasUntransferredRolloverWork","interruptedExecutionReceipt",
      src+";return {rolloverWatchdogMode,advanceRolloverWatchdog,resetRolloverRetryRound};")(
      j=>j?.id==="tx",p=>p==="/g/g-p-test/project",s=>s===draft,v=>v.queue?.length>0,v=>v.queue[0]?.submission?.acceptedUserKey);
    const {rolloverWatchdogMode:mode,advanceRolloverWatchdog:advance,resetRolloverRetryRound:reset}=helpers;
    const receipt={acceptedUserKey:"user:id:execute:13:abcd"};
    const v={scopeKey:scope,queue:[{kind:"rollover",status:"uncertain",submission:receipt},{text:"tiếp",repeatRemaining:"unlimited"}],newConversationMessage:"Start",pausedReason:"error",lastFailureCode:"conversation-length-limit",rolloverBlock:"execution-source-unverified",autoStopEnabled:true};
    const e={ready:true,notice:true,sourceVerified:true,busy:false,draft:false};
    check("watchdog accepts original stuck source",mode(v,scope,route,e,1000)==="source");
    let a=advance(null,"source",scope,route,"",1000);
    check("watchdog waits for full minute",!a.restart&&!advance(a.record,"source",scope,route,"",60999).restart);
    a=advance(a.record,"source",scope,route,"",61000);
    check("watchdog restarts after timeout",a.restart&&a.record.round===1);
    check("watchdog restarts repeatedly with cooldown",!advance(a.record,"source",scope,route,"",61001).restart&&advance(a.record,"source",scope,route,"",121000).record.round===2);
    check("watchdog deadline resets on scope or transfer change",!advance(a.record,"source",scope,route,"new",121000).restart&&!advance(a.record,"source","conversation:other",route,"",121000).restart);
    check("watchdog cannot override stop, completion, active run, unsaved draft or unverified route",[
      {userStopped:true},{pausedReason:"stopped"},{pausedReason:"condition-met"},{running:true},{storageFault:true},{queueStartAt:2000}
    ].every(x=>!mode({...v,...x},scope,route,e,1000))&&[{busy:true},{draft:true},{notice:false},{sourceVerified:false}].every(x=>!mode(v,scope,route,{...e,...x},1000)));
    check("orphan or foreign transfer ID is never erased",!mode({...v,rolloverId:"foreign"},scope,route,e,1000));
    const journal={id:"tx",scope,sourcePath:route,project:"g-p-test"};
    const pending={...v,rolloverId:"tx",rolloverJournal:journal,rolloverNavigationAttempts:3,rolloverNavigationAt:1000};
    check("watchdog recycles exhausted navigation for same journal",mode(pending,scope,route,e,1000)==="journal-source");
    reset(pending,"journal-source");
    check("retry reset preserves durable journal, receipt, queue and pause",pending.rolloverNavigationAttempts===0&&pending.rolloverNavigationAt===0&&pending.rolloverBlock===""&&pending.rolloverId==="tx"&&pending.rolloverJournal===journal&&pending.queue===v.queue&&pending.queue[0].submission===receipt&&pending.pausedReason==="error"&&pending.lastFailureCode==="conversation-length-limit"&&pending.autoStopEnabled);
    check("watchdog recognizes verified destination only",mode({...pending,scopeKey:draft,queue:[]},draft,"/g/g-p-test/project",{...e,notice:false},1000)==="journal-draft"&&!mode({...pending,scopeKey:draft},draft,"/g/g-p-other/project",e,1000));
    check("watchdog clears its observation when safety gate fails",advance(a.record,"",scope,route,"",121000).record===null);
    check("watchdog runs before normal rollover retry",content.includes("tickRolloverWatchdog();")&&content.includes("if(canRetryRolloverNavigation(state,notice)) navigateConversationRollover();"));
  }
  check("prepared marker is durable before insertion and actual click",content.indexOf('item.status="prepared";\n      item.submission=snapshot;')<content.indexOf("setComposerText(item.text);",content.indexOf('item.status="prepared";\n      item.submission=snapshot;'))&&content.includes('item.status="uncertain";\n      send.click();'));
  check("manual prepared send recovery saves under live lease",content.includes("async function recoverPreparedAfterManualSend()")&&content.includes("!preparedSubmissionAccepted(item)"));
  check("cleared prepared prompt may only be reinserted in the unchanged original view",preparedFixture({draft:""}).preparedViewMatches(pi)&&!preparedFixture({draft:"",key:"new"}).preparedViewMatches(pi));
  check("pre-click marker cannot authorize edited queue text",content.includes('textarea.readOnly = true;')&&content.includes('item.status==="pending" && !item.submission'));
  check("queue click does not fall back to a second Enter on delayed confirmation",content.includes('if (snapshot.prepared!==true && normalizeText(getComposerText()) === normalizeText(expectedText))'));
  check("click rechecks local lease after durable marker",content.includes('state.leaseExpiresAt<=Date.now()) {\n        markLeaseInterrupted("lease-lost");'));
  // Execute actual sendOne with a remounted Send control, not just static text.
  const sendSource=extract(content,"  async function waitForPreparedSendControl(","  function removeQueueItemById(");
  let composerText="",liveButton,clicks=0,staleClicks=0,insertions=0,writes=[];
  const mockState={leaseToken:"token",leaseScope:ps.scopeKey,leaseExpiresAt:Date.now()+180000};
  const item={id:"handoff",text:"handoff",status:"pending",kind:"rollover"};
  const snapshot={...ps,prepared:false};
  liveButton={isConnected:true,click:()=>{staleClicks++;}};
  const ctx={
    state:mockState,throwIfConversationLimit:()=>{},preparedSubmissionAccepted:()=>false,rememberRolloverAcceptance:()=>{},
    storageSet:async()=>{writes.push({status:item.status,prepared:item.submission?.prepared});return true;},
    renderUi:()=>{},getConversationWaitReason:()=>"",reportQueueWait:()=>{},waitFor:async fn=>{for(let i=0;i<5;i++){const result=fn();if(result)return result;}throw Error("fixture wait");},
    getComposerInput:()=>({}),waitUntilReadyBeforeSend:async()=>{},requireHighReasoningEffort:async()=>{},throwIfAborted:()=>{},
    makeSubmissionSnapshot:()=>({...snapshot}),ownsPreparedComposer:()=>composerText==="handoff",
    preparedViewMatches:()=>true,normalizeText:v=>String(v||"").trim(),getComposerText:()=>composerText,
    getScopeKeyForLocation:()=>ps.scopeKey,location:{pathname:ps.path},getTurnIdentity:()=>ps.userKeyBefore,
    getLatestUserTurn:()=>({}),getLastAssistantSignature:()=>ps.assistantSignatureBefore,
    isConversationReadyToSubmit:()=>true,setComposerText:v=>{composerText=v;insertions++;},
    wait:async()=>{},getSendButton:()=>liveButton,
    ensureQueueLeaseBeforeSend:async()=>{liveButton={isConnected:true,click:()=>{clicks++;composerText="";}};},
    assertReadyForSubmission:()=>{},waitForSubmissionConfirmed:async()=>{},
    waitForResponseFinished:async()=>true,markLeaseInterrupted:()=>{throw Error("lost");}
  };
  const sendFixture=new Function(...Object.keys(ctx),sendSource+";return sendOne;")(...Object.values(ctx));
  const sendOutcome=await sendFixture(item);
  check("handoff send uses live remounted button once",sendOutcome.completed&&insertions===1&&clicks===1&&staleClicks===0);
  check("handoff writes prepared then sending then awaiting-response",writes.some(x=>x.status==="prepared"&&x.prepared)&&writes.some(x=>x.status==="sending")&&writes.at(-1).status==="awaiting-response");

  {
    // Recreate the change.json failure: an empty project draft, model list
    // without High, bound Start message, valid queue lease.
    const phaseSource=extract(content,"  function bootstrapFreshDraft(","  async function sendOne(");
    const textSource=extract(content,"  function bootstrapAckText(","  function rolloverTargetPromptMatches(");
    const scope="draft-tab:7",conversation="conversation:abcdefgh",path="/g/g-p-test/project",chatPath="/g/g-p-test/c/abcdefgh";
    const row={id:"rollover-bootstrap",kind:"rollover",status:"waiting",text:"Start\n[CHATQUEUE:DONE]",repeatRemaining:1,submission:null};
    const next={id:"repeat",text:"tiếp",repeatRemaining:"unlimited",status:"pending"};
    const fixture={queue:[row,next],rolloverDraft:{id:"bootstrap",project:"g-p-test"},scopeKey:scope,activeRunScope:scope,leaseScope:scope,running:true};
    const loc={pathname:path};
    let nativeScope=scope,effort="medium",pickerAvailable=true,opened=false,turns=[],user=null,draft="",complete=false,saved=[],saveOk=true,strictCalls=0,selectionCalls=0,leaseCalls=0,proof=false,proofCalls=0,preparedView=true,mutateProof=false;
    const env={state:fixture,location:loc,document:{querySelector:()=>null},reasoningPreference:{pending:null},
      getScopeKeyForLocation:()=>nativeScope,isDraftScope:s=>s.startsWith("draft-tab:"),isConversationScope:s=>s.startsWith("conversation:"),
      isVerifiedProjectDraft:p=>p===path,rolloverTargetPromptMatches:(_v,_m,item)=>item.text===row.text,
      getConversationTurns:()=>turns,getLatestUserTurn:()=>user,getTurnIdentity:u=>u?.key||"",
      getComposerInput:()=>({}),isWorkComposer:()=>false,manualPasteBlocksComposer:()=>false,
      isConversationReadyToSubmit:()=>true,isConversationViewCurrent:()=>true,getAssistantCompletionControl:()=>complete,
      visibleReasoningMenus:()=>opened?[{}]:[],getReasoningPicker:()=>pickerAvailable?{getAttribute:()=>String(opened)}:null,
      reasoningEffortStatus:()=>pickerAvailable?(effort==="high"?"high":"not-high"):"unsupported",
      ensureHighReasoningEffort:async()=>{selectionCalls++;return effort==="high"||!pickerAvailable;},
      verifyOriginalPrompt:async(_user,text,firstOnly,_manual,owned)=>{proofCalls++;const valid=!draft||owned?.();if(mutateProof) draft="changed";return valid&&proof&&firstOnly&&text===row.text;},
      composeRolloverMessage:()=>startText,
      requireHighReasoningEffort:async()=>{strictCalls++;},throwIfAborted:()=>{},ensureQueueLeaseBeforeSend:async()=>{leaseCalls++;},
      normalizeText:v=>String(v||"").trim(),getComposerText:()=>draft,ownsPreparedComposer:item=>preparedView&&draft===item.text,
      storageSet:async()=>{saved.push(JSON.parse(JSON.stringify(fixture.queue)));return saveOk;},
      preparedViewMatches:()=>preparedView,composerTextMatches:text=>draft===text,setComposerText:text=>{draft=text;},
      waitForPreparedSendControl:async()=>{},markManagerDirty:()=>{},renderUi:()=>{},showToast:()=>{}};
    const flow=new Function(...Object.keys(env),textSource+phaseSource+";return {ensureQueueItemReasoning,bootstrapReasoningReady,stageBootstrapExecution,bootstrapAckText,repairBootstrapExecutionReceipt,bootstrapRetryCandidate};")(...Object.values(env));
    const startText=row.text;
    effort="high";await flow.ensureQueueItemReasoning(row);
    check("available High keeps the original one-shot Start",row.text===startText&&!row.bootstrapPhase&&saved.length===0);
    effort="medium";opened=true;let blocked=false;try{await flow.ensureQueueItemReasoning(row);}catch(_){blocked=true;}
    check("open native menu prevents acknowledgement fallback",blocked&&!row.bootstrapPhase&&saved.length===0);
    opened=false;draft="manual";blocked=false;try{await flow.ensureQueueItemReasoning(row);}catch(_){blocked=true;}
    check("unrelated draft is never overwritten by bootstrap",blocked&&!row.bootstrapPhase&&draft==="manual");
    draft="";pickerAvailable=false;await flow.ensureQueueItemReasoning(row);
    check("missing picker stages exact record-only suffix durably",row.bootstrapPhase==="ack"&&row.text===startText+"\n\nChỉ ghi nhận thông tin, chưa thực hiện"&&saved.at(-1)[0].text===row.text&&leaseCalls===1);
    check("acknowledgement is eligible without High only on bound empty draft",flow.bootstrapReasoningReady(row));
    nativeScope="draft-tab:other";check("foreign draft cannot use acknowledgement exception",!flow.bootstrapReasoningReady(row));nativeScope=scope;
    row.status="awaiting-response";row.submission={acceptedUserKey:"user:id:ack:5:abcd"};
    const outcome={submitted:true,completed:true};
    check("acknowledgement cannot advance without conversation migration",!flow.stageBootstrapExecution(fixture,row,outcome,scope,path,row.submission.acceptedUserKey));
    fixture.scopeKey=conversation;nativeScope=conversation;loc.pathname=chatPath;
    check("unfinished acknowledgement cannot stage execute",!flow.stageBootstrapExecution(fixture,row,{submitted:true,completed:false},conversation,chatPath,row.submission.acceptedUserKey));
    check("foreign acknowledgement receipt cannot stage execute",!flow.stageBootstrapExecution(fixture,row,outcome,conversation,chatPath,"user:id:other:5:abcd"));
    check("completed exact acknowledgement stages a single execute row",flow.stageBootstrapExecution(fixture,row,outcome,conversation,chatPath,row.submission.acceptedUserKey)&&fixture.queue[0].text==="hãy thực hiện"&&fixture.queue[0].bootstrapPhase==="execute"&&fixture.queue[1]===next&&next.repeatRemaining==="unlimited"&&fixture.rolloverDraft===null);
    const execute=fixture.queue[0];user={key:row.submission.acceptedUserKey};turns=[{role:"user"},{role:"assistant"}];complete=true;
    blocked=false;try{await flow.ensureQueueItemReasoning(execute);}catch(_){blocked=true;}
    check("missing High after acknowledgement preserves execution prompt",blocked&&!flow.bootstrapReasoningReady(execute)&&fixture.queue[0]===execute);
    pickerAvailable=true;effort="high";await flow.ensureQueueItemReasoning(execute);
    check("execution becomes eligible only with positively verified High",flow.bootstrapReasoningReady(execute));
    user={key:"user:id:manual:5:abcd"};check("intervening manual prompt blocks execution",!flow.bootstrapReasoningReady(execute));
    user={key:row.submission.acceptedUserKey};complete=false;check("missing completed reply blocks execution",!flow.bootstrapReasoningReady(execute));complete=true;
    await flow.ensureQueueItemReasoning(next);check("ordinary queue does not receive bootstrap bypass",strictCalls===1);
    // A completed Start may rerender after the draft becomes a conversation.
    // Recover only the exact sole acknowledgement via read-only proof.
    user={key:"user:virtual:11:abcd:5:dcba"};
    check("different DOM identity without authoritative prompt proof is blocked",!await flow.repairBootstrapExecutionReceipt(execute)&&proofCalls===1);
    proof=true;turns.push({role:"user"});
    check("intervening user blocks receipt repair",!await flow.repairBootstrapExecutionReceipt(execute));
    turns.pop();draft="manual";
    check("unowned draft blocks receipt repair",!await flow.repairBootstrapExecutionReceipt(execute));draft="";
    saveOk=false;let saveFailed=false;try{await flow.repairBootstrapExecutionReceipt(execute);}catch(_){saveFailed=true;}
    check("failed receipt persistence restores original key",saveFailed&&execute.bootstrapReceipt.userKey===row.submission.acceptedUserKey);
    saveOk=true;
    check("verified completed Start repairs changed DOM key and permits High execution",await flow.repairBootstrapExecutionReceipt(execute)&&flow.bootstrapReasoningReady(execute)&&execute.bootstrapReceipt.userKey===user.key);
    const retry={...fixture,pausedReason:"error",lastFailureCode:"handoff-unverified"};
    check("unsent execution can retry automatically after handoff error",flow.bootstrapRetryCandidate(retry,conversation,chatPath));
    check("High selection failure can retry automatically",flow.bootstrapRetryCandidate({...retry,lastFailureCode:"reasoning-high-unavailable"},conversation,chatPath));
    check("bootstrap retry cannot override stop, accepted submission, other chat or Auto Stop",!flow.bootstrapRetryCandidate({...retry,userStopped:true},conversation,chatPath)
      &&!flow.bootstrapRetryCandidate({...retry,pausedReason:"condition-met"},conversation,chatPath)
      &&!flow.bootstrapRetryCandidate({...retry,queue:[{...execute,status:"uncertain",submission:{}},next]},conversation,chatPath)
      &&!flow.bootstrapRetryCandidate(retry,conversation,"/c/other"));
    // ctt.json: the editor is filled and pre-click view matches, but the
    // original Start fingerprint changed since the initial receipt.
    const priorReceipt=execute.bootstrapReceipt;
    const snap={prepared:true,scopeKey:conversation,path:chatPath,userKeyBefore:"user:id:ack:5:changed"};
    execute.status="prepared";execute.submission=snap;draft=execute.text;user={key:snap.userKeyBefore};
    check("prepared execution is eligible for automatic Retry",flow.bootstrapRetryCandidate(retry,conversation,chatPath));
    proof=false;
    check("prepared draft cannot bypass original Start proof",!await flow.repairBootstrapExecutionReceipt(execute)&&execute.bootstrapReceipt===priorReceipt);
    proof=true;draft="manual";
    check("unrelated prepared editor blocks repair",!await flow.repairBootstrapExecutionReceipt(execute));draft=execute.text;
    preparedView=false;
    check("stale prepared snapshot blocks repair",!await flow.repairBootstrapExecutionReceipt(execute));preparedView=true;
    mutateProof=true;
    check("editor mutation during proof aborts repair",!await flow.repairBootstrapExecutionReceipt(execute)&&execute.bootstrapReceipt===priorReceipt);
    mutateProof=false;draft=execute.text;
    saveOk=false;saveFailed=false;try{await flow.repairBootstrapExecutionReceipt(execute);}catch(_){saveFailed=true;}
    check("failed prepared receipt save restores old binding",saveFailed&&execute.bootstrapReceipt===priorReceipt&&execute.submission===snap);saveOk=true;
    check("ctt.json prepared repair keeps exact draft, snapshot and unlimited tail",await flow.repairBootstrapExecutionReceipt(execute)&&flow.bootstrapReasoningReady(execute)&&execute.submission===snap&&draft===execute.text&&next.repeatRemaining==="unlimited");
    effort="medium";check("prepared recovery still requires High",!flow.bootstrapReasoningReady(execute));effort="high";
    execute.submission.acceptedUserKey="user:id:already:1:aaaa";
    check("accepted pre-click record cannot auto retry",!flow.bootstrapRetryCandidate(retry,conversation,chatPath));delete execute.submission.acceptedUserKey;
    execute.status="pending";execute.submission=null;draft="";
    const serialize=new Function("state","location","safeFailureCode","normalizeRepeatRemaining",extract(content,"  function serializeQueueState(","  function storageSet(")+";return serializeQueueState;")({},loc,v=>v||"",v=>v);
    const serialized=JSON.parse(JSON.stringify(serialize(fixture,conversation)));
    const restored={};
    const restore=new Function("state","uid","safeFailureCode","normalizeRepeatRemaining",extract(content,"  function applySavedQueueState(","  async function refreshQueueLimit(")+";return applySavedQueueState;")(restored,()=>"id",v=>v||"",v=>v);
    restore(serialized);
    check("execution phase and original receipt survive storage reload",restored.queue[0].bootstrapPhase==="execute"&&restored.queue[0].bootstrapReceipt.userKey===user.key&&restored.queue[0].bootstrapReceipt.ackText===row.text&&restored.queue[1].repeatRemaining==="unlimited");
    const run=extract(content,"  async function startQueue(","  let scheduled = false;");
    const completion=run.slice(run.indexOf("if (outcome.submitted && outcome.completed)"),run.indexOf("if (!outcome.completed || state.abort)"));
    check("acknowledgement does not trigger Auto Stop and stages execution before save",completion.includes("!acknowledging && state.autoStopEnabled")&&completion.indexOf("stageBootstrapExecution(")<completion.indexOf("await storageSet(state)"));
  }
  const awaitingDecision=new Function(extract(content,"  function retryAwaitingDecision(","  async function retryAwaitingResponse(")+";return retryAwaitingDecision;")();
  const receipt={id:"row",text:"continue",repeatRemaining:993,status:"awaiting-response",submission:{acceptedUserKey:"user:id:current:8:fixture"}};
  check("Retry never resends a submitted head while native response is incomplete",awaitingDecision(receipt,false,receipt.submission.acceptedUserKey)==="wait");
  check("Retry resumes positively identified accepted response without deleting row",awaitingDecision(receipt,true,receipt.submission.acceptedUserKey)==="resume");
  check("legacy or mismatched receipt requires explicit one-attempt review",awaitingDecision({...receipt,submission:{}},true,"")==="confirm-one"&&awaitingDecision(receipt,true,"different")==="confirm-one");
  const repeated=[{...receipt,submission:{...receipt.submission}},{id:"later",text:"later",repeatRemaining:3,status:"pending"}];
  repeats.consumeCompletedRepeat(repeated,"row");
  check("confirmed retry consumes exactly one of 993 repetitions, not whole row",repeated.length===2&&repeated[0].repeatRemaining===992&&repeated[0].status==="pending"&&repeated[0].submission===null&&repeated[1].repeatRemaining===3);
  check("awaiting Retry uses queue lease and preserves pending repetitions",content.includes("await retryAwaitingResponse();")&&content.includes("consumeCompletedRepeat(state.queue,item.id);")&&content.includes("Counted one completed send. All remaining repetitions are preserved."));

  const retrySource=extract(content,"  const ERROR_RETRY_LABEL","  function getComposerContainer(");
  const retryUser={closest:s=>s.includes("talvt")?retryOwner:null};
  const retryButton={disabled:false,isConnected:true,innerText:"",textContent:"",getAttribute:k=>k==="aria-label"?"Retry":null,closest:s=>s==="[data-talvt-turn-state]"?retryOwner:null,click:()=>retryClicks++};
  const retryError={parentElement:null,innerText:"Network error. Try again.",querySelector:()=>null,matches:()=>false};
  const retryOwner={parentElement:null,closest:()=>retryTranscript,querySelectorAll:()=>[retryButton],getAttribute:()=>"in_progress"};
  const retryTranscript={querySelectorAll:()=>[retryOwner]};
  retryButton.parentElement=retryError;retryError.parentElement=retryOwner;
  let retryClicks=0,retryNow=10000,retryBusy=false,retryStop=false,retryActiveOwner=null,retryOtherTurn=false;
  const retryState={initialized:true,running:true,scopeKey:"conversation:fixture",activeRunScope:"conversation:fixture",leaseScope:"conversation:fixture",leaseToken:"token",leaseExpiresAt:999999,queue:[{status:"awaiting-response",submission:{acceptedUserKey:"user:id:fixture"}}]};
  let retryHardExpired=false;
  const retryCtx={state:retryState,timeoutRolloverReceipt:()=>retryHardExpired,location:{pathname:"/c/fixture"},normalizeText:v=>String(v||"").trim(),getLatestUserTurn:()=>retryUser,isConversationViewCurrent:()=>true,getTurnIdentity:()=>"user:id:fixture",isVisible:()=>true,isCqsUi:()=>false,getLatestAssistantTurn:()=>null,getScopeKeyForLocation:()=>"conversation:fixture",getComposerText:()=>"",getNativeStopButton:()=>retryStop,getStreamingIndicator:()=>false,getActiveDictationControl:()=>false,getTranscriptionIndicator:()=>false,isWorkComposer:()=>false,getComposerInput:()=>({}),getActiveWorkIndicator:owner=>{retryActiveOwner=owner;return retryBusy},findConversationLimitNotice:()=>false,Date:{now:()=>retryNow},captureQueueDiagnostic:()=>{},showToast:()=>{},tr:(_z,en)=>en};
  const retryFn=new Function(...Object.keys(retryCtx),retrySource+";return {findErrorRetryEvidence,nativeRetryOwnsQueue,autoRetryOnError,autoRetry};")(...Object.values(retryCtx));
  check("native Retry uses accessible label and nearby network error on current virtual turn",retryFn.findErrorRetryEvidence()?.button===retryButton);
  check("native Retry requires stable observation",!retryFn.autoRetryOnError()&&retryClicks===0);
  retryNow+=3000;retryHardExpired=true;
  check("independent native Retry never clicks after hard timeout",!retryFn.autoRetryOnError()&&retryClicks===0);
  retryHardExpired=false;check("native network Retry clicks once without consuming queue head",retryFn.autoRetryOnError()&&retryClicks===1&&retryState.queue[0].status==="awaiting-response"&&retryActiveOwner===retryOwner);
  retryNow+=10000;retryBusy=true;check("independent active work blocks native Retry",!retryFn.autoRetryOnError()&&retryClicks===1);
  retryBusy=false;retryStop=true;check("native stop blocks Retry",!retryFn.autoRetryOnError());retryStop=false;
  retryState.leaseExpiresAt=0;check("expired queue lease blocks native Retry",!retryFn.autoRetryOnError());retryState.leaseExpiresAt=999999;
  retryState.queue[0].submission.acceptedUserKey="another";check("wrong accepted prompt blocks native Retry",!retryFn.autoRetryOnError());retryState.queue[0].submission.acceptedUserKey="user:id:fixture";
  retryError.innerText="Retry";check("generic retry without error is ignored",!retryFn.findErrorRetryEvidence());retryError.innerText="Network error";
  retryTranscript.querySelectorAll=()=>[retryOwner,{}];check("historical Retry button cannot be clicked",!retryFn.findErrorRetryEvidence());retryTranscript.querySelectorAll=()=>[retryOwner];
  retryFn.autoRetry.count=5;retryNow+=100000;retryFn.autoRetryOnError();retryNow+=3000;check("retry exhaustion preserves submitted row",!retryFn.autoRetryOnError()&&retryFn.autoRetry.exhausted&&retryClicks===1);

  {
    let foreign=false,hiddenButton=false,disabled=false,wrongAlert=false,insideProse=false,duplicate=false,clicks=0;
    const other={},modern={getAttribute:()=>"in_progress",closest:()=>transcript,querySelectorAll:()=>[]};
    const wrapper={contains:n=>n===modern,closest:()=>transcript,querySelectorAll:s=>s==="aside[role='alert']"?[alert]:[]};
    const transcript={querySelectorAll:s=>s==="[data-virtualized-turn]"?(foreign?[wrapper,other]:[wrapper]):[modern]};
    const user={closest:s=>s.includes("virtualized-turn")?wrapper:s.includes("talvt")?modern:null};
    const assistant={closest:s=>s.includes("virtualized-turn")?wrapper:modern};
    const button={innerText:"Retry",textContent:"Retry",get disabled(){return disabled},isConnected:true,getAttribute:()=>null,closest:s=>s==="aside[role='alert']"?alert:null,click:()=>clicks++};
    const alert={get innerText(){return wrongAlert?"Other error Retry":"Error in message stream Retry"},closest:s=>s==="[data-virtualized-turn]"?wrapper:insideProse?{}:null,querySelectorAll:()=>duplicate?[button,{...button}]:[button]};
    const scope="conversation:fixture",key="user:id:abc:4:abcd";
    const state={running:true,initialized:true,scopeKey:scope,activeRunScope:scope,leaseScope:scope,leaseToken:"token",leaseExpiresAt:999999,queue:[{status:"awaiting-response",submission:{acceptedUserKey:key}}]};
    const env={state,timeoutRolloverReceipt:()=>false,location:{pathname:"/c/fixture"},normalizeText:v=>String(v||"").trim(),getLatestUserTurn:()=>user,getLatestAssistantTurn:()=>assistant,isConversationViewCurrent:()=>true,getTurnIdentity:()=>key,isVisible:n=>n!==button||!hiddenButton,isCqsUi:()=>false,getScopeKeyForLocation:()=>scope,getComposerText:()=>"",findConversationLimitNotice:()=>false,getNativeStopButton:()=>false,getStreamingIndicator:()=>false,getActiveDictationControl:()=>false,getTranscriptionIndicator:()=>false,isWorkComposer:()=>false,getComposerInput:()=>({}),getActiveWorkIndicator:()=>false,Date:{now:()=>10000},captureQueueDiagnostic:()=>{},showToast:()=>{},tr:(_z,en)=>en};
    const f=new Function(...Object.keys(env),retrySource+";return {findErrorRetryEvidence,autoRetryOnError};")(...Object.values(env));
    check("actual selector recognizes sibling stream alert with text-only Retry",f.findErrorRetryEvidence()?.streamAlert===true&&f.findErrorRetryEvidence()?.button===button);
    check("stream alert is excluded from native click path",!f.autoRetryOnError()&&clicks===0);
    foreign=true;check("historical virtualized turn excluded",!f.findErrorRetryEvidence());foreign=false;
    wrongAlert=true;check("unrelated alert excluded",!f.findErrorRetryEvidence());wrongAlert=false;
    hiddenButton=true;check("hidden Retry excluded",!f.findErrorRetryEvidence());hiddenButton=false;
    disabled=true;check("disabled Retry excluded",!f.findErrorRetryEvidence());disabled=false;
    insideProse=true;check("rendered prose excluded",!f.findErrorRetryEvidence());insideProse=false;
    duplicate=true;check("ambiguous buttons excluded",!f.findErrorRetryEvidence());duplicate=false;
    const rsource=extract(content,"  const STREAM_RECOVERY_TEXT=","  async function stageResponseResend(");
    let draft="",sig="sig",currentKey=key,stream=true,complete=false;
    const item={text:"bị lỗi, hãy thử lại",status:"pending",streamRecovery:{originalText:"tiếp",beforeSend:true},responseRetry:{scope,path:"/c/fixture",userKey:key,assistantSignature:"sig",reason:"stream-recovery"}};
    state.queue=[item];
    const ctx={...env,state,location:{pathname:"/c/fixture"},navigator:{onLine:true},document:{querySelectorAll:()=>[]},getTurnIdentity:()=>currentKey,getComposerText:()=>draft,acceptedPromptTextMatches:()=>false,getLastAssistantSignature:()=>sig,responseRetryIdle:()=>true,findErrorRetryEvidence:()=>stream?{streamAlert:true,userKey:key,modern}:null,nativeRetryHardBlocked:()=>false,getAssistantCompletionControl:()=>complete,composerTextMatches:s=>s===draft};
    const fn=new Function(...Object.keys(ctx),rsource+";return responseRetryReady;")(...Object.values(ctx));
    check("special recovery bypasses old-prompt equality only on bound error",fn(item));
    item.status="prepared";draft=item.text;check("prepared recovery draft passes native Send guard",fn(item));
    draft="manual";check("unowned draft blocks recovery Send",!fn(item));draft=item.text;
    currentKey="other";check("changed latest user blocks special Send",!fn(item));currentKey=key;
    stream=false;check("disappearing stream alert blocks special Send",!fn(item));stream=true;
    complete=true;check("late real completion blocks special Send",!fn(item));complete=false;
    sig="new";check("changed assistant signature blocks special Send",!fn(item));sig="sig";
    state.abort=true;check("Stop blocks special Send",!fn(item));state.abort=false;
  }
  {
    const source=extract(content,"  const STREAM_RECOVERY_TEXT=","  function responseRetryReady(");
    const scope="conversation:fixture-stream",path="/c/fixture-stream",key="user:id:old:4:abcd";
    const item={id:"row",text:"tiếp",status:"waiting",repeatRemaining:"unlimited"};
    const state={queue:[item],scopeKey:scope,activeRunScope:scope,leaseScope:scope,leaseToken:"token",leaseExpiresAt:999999, running:true};
    const alert={},owner={getAttribute:()=>complete?"complete":"in_progress"};
    const evidence={streamAlert:true,userKey:key,errorNode:alert,modern:owner};
    let now=10000,complete=false,busy=false,draft="",online=true,saveOk=true,scopeNow=scope,writes=0;
    const env={state,timeoutRolloverReceipt:()=>false,location:{pathname:path},navigator:{get onLine(){return online;}},document:{querySelectorAll:()=>[]},Date:{now:()=>now},
      normalizeText:v=>String(v||"").trim(),getComposerText:()=>draft,getScopeKeyForLocation:()=>scopeNow,isConversationScope:s=>s.startsWith("conversation:"),
      isConversationViewCurrent:()=>true,findConversationLimitNotice:()=>false,getTurnIdentity:()=>key,getLatestUserTurn:()=>({}),
      nativeRetryHardBlocked:()=>busy,responseRetryIdle:()=>!busy,acceptedCompletionRoute:()=>true,isVisible:()=>true,isCqsUi:()=>false,
      getLastAssistantSignature:()=>"sig",ensureQueueLeaseBeforeSend:async()=>{},findErrorRetryEvidence:()=>evidence,
      storageSet:async()=>{writes++;return saveOk;},markManagerDirty:()=>{},renderUi:()=>{},captureQueueDiagnostic:()=>{},showToast:()=>{}};
    const f=new Function(...Object.keys(env),source+";return {observeStreamError,streamRecoveryEligible,stageStreamRecovery};")(...Object.values(env));
    const observation=f.observeStreamError(null,evidence);
    check("stream alert must be stable for 2.5 seconds",!observation.ready&&!f.observeStreamError(observation.record,evidence,now+2000).ready&&f.observeStreamError(observation.record,evidence,now+2500).ready);
    check("before-send stream recovery eligible on current leased conversation",f.streamRecoveryEligible(item,evidence));
    busy=true;check("live activity blocks stream recovery",!f.streamRecoveryEligible(item,evidence));busy=false;
    draft="manual";check("manual composer text blocks stream recovery",!f.streamRecoveryEligible(item,evidence));draft="";
    complete=true;check("completed turn blocks stream recovery",!f.streamRecoveryEligible(item,evidence));complete=false;
    scopeNow="conversation:other";check("foreign conversation blocks stream recovery",!f.streamRecoveryEligible(item,evidence));scopeNow=scope;
    saveOk=false;let failed=false;try{await f.stageStreamRecovery(item,evidence);}catch(_){failed=true;}
    check("failed durable write restores original queue item",failed&&item.text==="tiếp"&&item.status==="waiting"&&!item.streamRecovery&&!item.responseRetry);
    saveOk=true;
    check("stream recovery stages exact special message without consuming Unlimited",await f.stageStreamRecovery(item,evidence)&&item.text==="bị lỗi, hãy thử lại"&&item.streamRecovery.originalText==="tiếp"&&item.streamRecovery.beforeSend&&item.repeatRemaining==="unlimited"&&item.responseRetry.reason==="stream-recovery");
    const consume=new Function(extract(content,"  function normalizeRepeatRemaining(","  function serializeQueueState(")+";return consumeCompletedRepeat;")();
    consume(state.queue,item.id);
    check("previous-response recovery restores unsent original queue row",state.queue[0]===item&&item.status==="pending"&&item.text==="tiếp"&&!item.streamRecovery&&item.repeatRemaining==="unlimited");
    item.status="awaiting-response";item.submission={acceptedUserKey:key};item.repeatRemaining=3;
    check("after-send stream recovery retains original accepted receipt",await f.stageStreamRecovery(item,evidence)&&!item.streamRecovery.beforeSend&&item.streamRecovery.originalSubmission.acceptedUserKey===key);
    consume(state.queue,item.id);
    check("after-send completed recovery counts just one original repetition",item.text==="tiếp"&&item.repeatRemaining===2&&item.status==="pending");
    item.status="awaiting-response";item.submission={acceptedUserKey:"foreign"};
    check("mismatched accepted receipt blocks recovery",!f.streamRecoveryEligible(item,evidence));
    item.submission={acceptedUserKey:key};item.bootstrapPhase="ack";
    check("bootstrap acknowledgement cannot use ordinary stream recovery",!f.streamRecoveryEligible(item,evidence));delete item.bootstrapPhase;
    item.streamRecovery={attempts:5,originalText:"tiếp",beforeSend:false};
    failed=false;try{await f.stageStreamRecovery(item,evidence);}catch(_){failed=true;}
    check("recovery chain has bounded attempt budget",failed);
    check("special recovery uses regular durable send loop rather than native click",content.includes('if(readyOutcome==="stream-recovery") return {submitted:false,completed:"resend"}')&&content.includes('evidence.streamAlert || !nativeRetryOwnsQueue(evidence)'));
  }

  const effortSource=extract(content,"  const REASONING_PICKER=","  function isAttachmentPreviewControl(");
  let effort="medium",effortOpen=false,effortClick=0,effortNow=20000,effortPath="/c/fixture",effortBusy=false,effortDraft="",effortPresent=true,effortDisabled=false;
  const option=(label,disabled=false)=>({innerText:label,textContent:label,childElementCount:0,isConnected:true,getAttribute:k=>k==="data-disabled"&&disabled?"":null,closest:()=>effortMenu,querySelectorAll:()=>[],click:()=>{effortClick++;effort="high";effortOpen=false;}});
  const mediumOption=option("Medium"),highOption=option("High"),extraOption=option("Extra High");
  let effortOptions=[mediumOption,highOption,extraOption];
  const effortMenu={id:"fixture-menu",getAttribute:()=>null,querySelectorAll:s=>s==="span"?[]:effortOptions,dispatchEvent:()=>{effortOpen=false;}};
  const effortPicker={id:"picker",isConnected:true,getAttribute:k=>k==="data-selected-reasoning-effort"?effort:k==="aria-expanded"?String(effortOpen):k==="aria-controls"?"fixture-menu":null,dispatchEvent:()=>{effortOpen=true},click:()=>{effortOpen=true}};
  const effortRoot={querySelectorAll:()=>effortPresent?[effortPicker]:[]};
  const effortState={};
  const effortReports=[];
  const effortContext={captureQueueDiagnostic:(...args)=>effortReports.push(args),console:{warn:()=>{}},state:effortState,location:{get pathname(){return effortPath;}},getScopeKeyForLocation:()=>effortPath,document:{querySelectorAll:()=>effortOpen?[effortMenu]:[],querySelector:()=>null},getComposerInput:()=>({closest:()=>effortRoot}),getComposerRoot:()=>effortRoot,isVisible:()=>true,isCqsUi:()=>false,isDisabled:n=>n===effortPicker&&effortDisabled,isWorkComposer:()=>false,getTurnIdentity:()=>"user:fixture",getLatestUserTurn:()=>({}),normalizeText:v=>String(v||"").replace(/\s+/g," ").trim(),getComposerText:()=>effortDraft,getNativeStopButton:()=>false,getStreamingIndicator:()=>false,getActiveWorkIndicator:()=>effortBusy,getActiveDictationControl:()=>false,getTranscriptionIndicator:()=>false,findConversationLimitNotice:()=>false,PointerEvent:class{constructor(type,init){this.type=type;Object.assign(this,init);}},KeyboardEvent:class{constructor(type,init){this.type=type;Object.assign(this,init);}},Date:{now:()=>effortNow},wait:async ms=>{effortNow+=ms}};
  const effortFn=new Function(...Object.keys(effortContext),effortSource+";return {ensureHighReasoningEffort,reasoningReady,findHighReasoningOption,reasoningEffortStatus,requireHighReasoningEffort,reasoningPreference,effortDebugHtml,readReasoningSlider};")(...Object.values(effortContext));
  check("native High only, never Extra High",effortFn.findHighReasoningOption(effortMenu)===highOption);
  {
  const modelList=rows=>({matches:s=>s==="[data-model-picker-list='true']",querySelectorAll:()=>rows,getAttribute:()=>null,isConnected:true});
  const radio=label=>({...option(label),matches:s=>s==="[role='menuitemradio']"});
  const highRadio=radio("Thinking (High)"),unknownRadio=radio("GPT-6.2 Thinking"),mediumRadio=radio("Medium"),extraRadio=radio("Extra High");
  let lists=[modelList([unknownRadio,highRadio,extraRadio])];
  const savedMenuQuery=effortMenu.querySelectorAll;
  effortMenu.querySelectorAll=s=>s==="[data-model-picker-list='true']"?lists:[unknownRadio,highRadio,extraRadio];
  check("new model-picker recognizes explicit High radio only",effortFn.findHighReasoningOption(effortMenu)===highRadio);
  lists=[modelList([mediumRadio,unknownRadio,extraRadio])];
  check("new picker never guesses model radio by position",!effortFn.findHighReasoningOption(effortMenu));
  lists=[modelList([highRadio,radio("High effort")])];
  check("ambiguous explicit High choices are blocked",!effortFn.findHighReasoningOption(effortMenu));
  const hiddenRadio=radio("High");hiddenRadio.getAttribute=k=>k==="aria-hidden"?"true":null;
  lists=[modelList([hiddenRadio,unknownRadio])];
  check("hidden High in inactive model-picker view is blocked",!effortFn.findHighReasoningOption(effortMenu));
  effortMenu.querySelectorAll=savedMenuQuery;
  }

  check("Medium is changed to High through native menu and verified",await effortFn.ensureHighReasoningEffort()&&effortClick===1&&effortFn.reasoningReady());
  check("already High does not open the menu",await effortFn.ensureHighReasoningEffort()&&effortClick===1&&!effortOpen);
  effort="medium";effortBusy=true;check("active work prevents reasoning selection",!await effortFn.ensureHighReasoningEffort()&&effortClick===1);effortBusy=false;
  effortOptions=[mediumOption,extraOption];check("missing High never chooses another effort",!await effortFn.ensureHighReasoningEffort()&&effortClick===1&&!effortOpen);
  effortOptions=[option("High",true),extraOption];check("disabled High never clicked",!await effortFn.ensureHighReasoningEffort()&&effortClick===1);
  effortPresent=false;check("remounted or missing known picker is not considered ready",effortFn.reasoningEffortStatus()==="unavailable"&&!effortFn.reasoningReady());effortPresent=true;
  effortOptions=[highOption];effortDisabled=true;let effortFailed=false;try{await effortFn.requireHighReasoningEffort()}catch(e){effortFailed=/High reasoning effort/.test(e.message)}check("unverified High prevents automated send",effortFailed);effortDisabled=false;

  effort="medium";effortOpen=false;effortOptions=[];
  const span=(label,children=[])=>({textContent:label,innerText:label,childElementCount:children.length,isConnected:true,getAttribute:()=>null,closest:()=>null,querySelectorAll:()=>children,click:()=>{effortClick++;effort="high";effortOpen=false;}});
  const spanHigh=span("High"),spanMedium=span("Medium"),spanExtra=span("Extra High");
  const wrap=span("High",[spanHigh]);spanHigh.parentElement=wrap;wrap.parentElement=effortMenu;
  effortMenu.querySelectorAll=s=>s==="span"?[wrap,spanHigh,spanMedium,spanExtra]:[];
  check("nested plain High span found without menuitem role",effortFn.findHighReasoningOption(effortMenu)===spanHigh);
  check("plain span activation verifies native High",await effortFn.ensureHighReasoningEffort()&&effortClick===2&&effortFn.reasoningReady());
  const splitHigh=span("High"),splitParent=span("Extra High",[splitHigh]);splitHigh.parentElement=splitParent;splitParent.parentElement=effortMenu;
  effortMenu.querySelectorAll=s=>s==="span"?[splitParent,splitHigh]:[];
  check("split Extra High label rejected",!effortFn.findHighReasoningOption(effortMenu));
  effortMenu.querySelectorAll=s=>s==="span"?[spanHigh,span("High")]:[];
  check("ambiguous duplicate High spans rejected",!effortFn.findHighReasoningOption(effortMenu));
  effortMenu.querySelectorAll=s=>s==="span"?[spanHigh]:[];
  wrap.getAttribute=k=>k==="aria-disabled"?"true":null;
  check("disabled span ancestor rejected",!effortFn.findHighReasoningOption(effortMenu));
  wrap.getAttribute=()=>null;

  check("reasoning failure captured automatically before menu cleanup",effortReports.length>0&&effortFn.reasoningPreference.lastFailure.snapshots.some(s=>s.stage==="menu-open"));
  const debugText={nodeType:3,nodeValue:"secret@example.com"};
  const debugHigh={nodeType:3,nodeValue:"High"};
  const debugNode={nodeType:1,tagName:"SPAN",attributes:[{name:"id",value:"secret-id"},{name:"aria-label",value:"High"},{name:"data-user-id",value:"private-account"},{name:"onclick",value:"secret-function"},{name:"href",value:"https://private.example"}],childNodes:[debugText,debugHigh]};
  const debug=effortFn.effortDebugHtml(debugNode);
  check("effort HTML retains known High label and structural attributes",debug.html.includes('aria-label="High"')&&debug.html.includes("High")&&debug.html.includes('id="local-1"'));
  check("effort HTML redacts arbitrary text identifiers and excludes URLs handlers",!["secret@example.com","secret-id","private-account","secret-function","private.example"].some(v=>debug.html.includes(v)));
  const debugInput={nodeType:1,tagName:"INPUT",attributes:[{name:"value",value:"secret-draft"}],matches:()=>true,childNodes:[]};
  check("effort capture excludes composer input",effortFn.effortDebugHtml(debugInput).html==="<redacted-element/>");
  check("effort failure embedded in standard diagnostics",content.includes("reasoningSelectionFailure:reasoningPreference.lastFailure"));
  check("queued and scheduled sends verify High before final native click",content.includes("await requireHighReasoningEffort();")&&content.includes('if (item?.bootstrapPhase ? !bootstrapReasoningReady(item) : !reasoningReady()) throw new Error("High reasoning effort'));
  {
  Object.assign(effortState,{useCurrentModel:true,running:true,scopeKey:effortPath,activeRunScope:effortPath});
  effort="medium";effortOpen=false;const clicksBeforePolicy=effortClick;
  check("explicit current-model policy preserves selected model",await effortFn.ensureHighReasoningEffort()&&effortFn.reasoningReady()&&effortClick===clicksBeforePolicy);
  effortOpen=true;check("current model policy blocks an open native picker",!effortFn.reasoningReady()&&!await effortFn.ensureHighReasoningEffort());effortOpen=false;
  effortState.scheduledSendActive=true;check("scheduled send retains strict High",!effortFn.reasoningReady());effortState.scheduledSendActive=false;
  effortState.activeRunScope="foreign";check("other conversation cannot inherit live model exception",!effortFn.reasoningReady());
  effortState.activeRunScope=effortPath;effortState.useCurrentModel=false;check("Require High restores strict check",!effortFn.reasoningReady());
  Object.assign(effortState,{running:false,scopeKey:"",activeRunScope:""});
  }


  // Regression fixture from nl.json: visible menuitem row, power-slider
  // root, three selected-dot spans, invisible ARIA thumb, no High text.
  let sliderIndex=0,sliderMax=2,sliderLocked=false,sliderMode="row",sliderKeys=0,sliderClicks=0,sliderNames=["none","medium","high"],sliderSelectedOverride=null;
  const sliderNode=(attrs={})=>({isConnected:true,getAttribute:k=>Object.prototype.hasOwnProperty.call(attrs,k)?attrs[k]:null,querySelectorAll:()=>[],dispatchEvent:()=>{},focus:()=>{}});
  const sliderThumb=sliderNode();sliderThumb.getAttribute=k=>({"aria-valuemin":"0","aria-valuemax":String(sliderMax),"aria-valuenow":String(sliderIndex)}[k]??null);
  const sliderAdvance=delta=>{sliderIndex=Math.max(0,Math.min(sliderMax,sliderIndex+delta));effort=sliderNames[sliderIndex];};
  const keyHandler=kind=>e=>{if(e.type==="keydown"&&sliderMode===kind){sliderKeys++;sliderAdvance(e.key==="ArrowRight"?1:-1);}};
  sliderThumb.dispatchEvent=keyHandler("thumb");
  const sliderTrack=sliderNode();sliderTrack.getAttribute=k=>k==="data-locked"?String(sliderLocked):null;
  const sliderDots=Array.from({length:5},(_,i)=>{const n=sliderNode();n.getAttribute=k=>k==="data-selected"?String(i===(sliderSelectedOverride??sliderIndex)):null;n.getBoundingClientRect=()=>({left:i*20,top:0,width:10,height:10});n.dispatchEvent=e=>{if(e.type==="pointerup"&&sliderMode==="pointer"){sliderClicks++;sliderAdvance(i-sliderIndex);}};n.click=()=>{if(sliderMode==="click"){sliderClicks++;sliderAdvance(i-sliderIndex);}};return n;});
  sliderTrack.querySelectorAll=s=>s==="span[data-selected]"?sliderDots.slice(0,sliderMax+1):[];
  const sliderRoot=sliderNode();sliderRoot.querySelectorAll=s=>s.includes("data-locked")?[sliderTrack]:s.includes("aria-valuemin")?[sliderThumb]:[];
  const sliderRow=sliderNode();sliderRow.querySelectorAll=s=>s==="[data-model-picker-power-slider]"?[sliderRoot]:[];sliderRow.dispatchEvent=keyHandler("row");
  sliderRow.parentElement=effortMenu;sliderRoot.parentElement=sliderRow;sliderTrack.parentElement=sliderRoot;sliderDots.forEach(n=>n.parentElement=sliderTrack);
  effortMenu.querySelectorAll=s=>s==="[data-reasoning-slider='true']"?[sliderRow]:[];
  const resetSlider=(index,mode,names=["none","medium","high"])=>{sliderIndex=index;sliderNames=names;sliderMax=names.length-1;effort=names[index];sliderMode=mode;effortOpen=false;sliderKeys=0;sliderClicks=0;sliderLocked=false;sliderSelectedOverride=null;};
  resetSlider(0,"row");
  check("nl.json unlabeled slider shape is recognized",effortFn.readReasoningSlider(effortMenu)?.dotsVerified===true);
  check("Instant reaches High using native slider row keys",await effortFn.ensureHighReasoningEffort()&&sliderKeys===2&&sliderIndex===2&&!effortOpen);
  resetSlider(1,"thumb");
  check("slider thumb keyboard fallback reaches High",await effortFn.ensureHighReasoningEffort()&&sliderKeys===1&&sliderIndex===2);
  resetSlider(0,"pointer");
  check("native slider dot pointer fallback advances one stop at a time",await effortFn.ensureHighReasoningEffort()&&sliderClicks===2&&sliderIndex===2);
  resetSlider(1,"click");
  check("slider dot click fallback reaches High",await effortFn.ensureHighReasoningEffort()&&sliderClicks===1);
  resetSlider(0,"row",["none","medium","high","xhigh"]);
  check("four-stop slider stops at High not Extra High",await effortFn.ensureHighReasoningEffort()&&sliderIndex===2&&sliderKeys===2);
  resetSlider(3,"row",["none","medium","high","xhigh"]);
  check("Extra High moves down one step to High",await effortFn.ensureHighReasoningEffort()&&sliderIndex===2&&sliderKeys===1);
  resetSlider(0,"row",["none","medium","xhigh"]);
  check("ordinal alone cannot falsely confirm High",!await effortFn.ensureHighReasoningEffort()&&!effortFn.reasoningReady());
  resetSlider(0,"row");sliderLocked=true;
  check("locked slider is not changed",!await effortFn.ensureHighReasoningEffort()&&sliderKeys===0&&sliderClicks===0);
  resetSlider(0,"pointer");sliderSelectedOverride=1;
  check("inconsistent slider dots cannot be clicked",!await effortFn.ensureHighReasoningEffort()&&sliderClicks===0);
  resetSlider(0,"none");
  check("unresponsive slider logs bounded attempts without sending",!await effortFn.ensureHighReasoningEffort()&&effortFn.reasoningPreference.lastFailure.stage==="slider-no-progress"&&effortFn.reasoningPreference.lastFailure.sliderActions.length===4);

  // change(1).json: root > track > visible menuitem > progress dots and
  // hidden ARIA thumb. Multiple leading dots are selected at Medium.
  const legacyRootQuery=sliderRoot.querySelectorAll,legacyRowQuery=sliderRow.querySelectorAll;
  const legacyDotGetters=sliderDots.map(n=>n.getAttribute);
  const originalContains=effortMenu.contains;
  effortMenu.contains=n=>n===sliderRoot||n===sliderTrack||n===sliderRow||sliderDots.includes(n);
  sliderRoot.parentElement=effortMenu;sliderTrack.parentElement=sliderRoot;
  sliderRow.parentElement=sliderTrack;sliderThumb.parentElement=sliderRow;
  sliderDots.forEach((n,i)=>{n.parentElement=sliderRow;n.getAttribute=k=>k==="data-selected"?String(i<=sliderIndex):null;});
  sliderRow.querySelectorAll=()=>[];
  sliderRow.closest=s=>s==="[data-model-picker-power-slider]"?sliderRoot:null;
  resetSlider(1,"row");
  const newSlider=effortFn.readReasoningSlider(effortMenu);
  check("new enclosing power-slider root and filled-prefix dots recognized",newSlider?.layout==="enclosing-root"&&newSlider.dotMode==="filled-prefix"&&newSlider.now===1&&newSlider.dotsVerified);
  check("new slider selects High through visible row keyboard",await effortFn.ensureHighReasoningEffort()&&sliderIndex===2&&sliderKeys===1&&!effortOpen);
  resetSlider(1,"thumb");
  check("new slider retains hidden thumb keyboard fallback",await effortFn.ensureHighReasoningEffort()&&sliderIndex===2&&sliderKeys===1);
  resetSlider(1,"pointer");
  check("new cumulative slider supports pointer fallback",await effortFn.ensureHighReasoningEffort()&&sliderClicks===1&&sliderIndex===2);
  resetSlider(1,"click");
  check("new cumulative slider supports click fallback",await effortFn.ensureHighReasoningEffort()&&sliderClicks===1&&sliderIndex===2);
  resetSlider(0,"row",["none","medium","high","xhigh"]);
  check("new four-stop slider stops at verified High",await effortFn.ensureHighReasoningEffort()&&sliderIndex===2&&sliderKeys===2);
  resetSlider(3,"row",["none","medium","high","xhigh"]);
  check("new slider decreases Extra High to High",await effortFn.ensureHighReasoningEffort()&&sliderIndex===2&&sliderKeys===1);
  resetSlider(1,"pointer");
  sliderDots[0].getAttribute=k=>k==="data-selected"?"false":null;
  sliderDots[2].getAttribute=k=>k==="data-selected"?"true":null;
  check("inconsistent filled prefix cannot authorize dot click",!effortFn.readReasoningSlider(effortMenu).dotsVerified&&!await effortFn.ensureHighReasoningEffort()&&sliderClicks===0);
  sliderDots.forEach((n,i)=>{n.getAttribute=k=>k==="data-selected"?String(i<=sliderIndex):null;});
  resetSlider(1,"row");sliderLocked=true;
  check("new locked slider is never activated",!await effortFn.ensureHighReasoningEffort()&&sliderKeys===0);
  resetSlider(1,"row");effortMenu.contains=()=>false;
  check("enclosing root outside owned menu is rejected",!effortFn.readReasoningSlider(effortMenu));
  effortMenu.contains=n=>n===sliderRoot;
  sliderRow.querySelectorAll=s=>s==="[data-model-picker-power-slider]"?[sliderNode()]:[];
  check("competing nested and enclosing roots are rejected",!effortFn.readReasoningSlider(effortMenu));
  sliderRow.querySelectorAll=()=>[];
  resetSlider(1,"row",["none","medium","xhigh"]);
  check("new slider cannot treat maximum ordinal as proof of High",!await effortFn.ensureHighReasoningEffort()&&!effortFn.reasoningReady());
  // Restore old shape and recheck legacy recognition after exercising new UI.
  sliderRoot.querySelectorAll=legacyRootQuery;sliderRow.querySelectorAll=legacyRowQuery;
  delete sliderRow.closest;effortMenu.contains=originalContains;
  sliderRoot.parentElement=sliderRow;sliderRow.parentElement=effortMenu;
  sliderDots.forEach((n,i)=>{n.getAttribute=legacyDotGetters[i];n.parentElement=sliderTrack;});
  resetSlider(1,"row");
  check("legacy nested-root slider still selects High after new variant",await effortFn.ensureHighReasoningEffort()&&sliderKeys===1&&sliderIndex===2);

  // can_close.json: High is selected while the linked popup stays open.
  const oldPickerDispatch=effortPicker.dispatchEvent,oldPickerClick=effortPicker.click,oldMenuDispatch=effortMenu.dispatchEvent;
  let closeEscapes=0,closeToggles=0,closeClicks=0;
  effortMenu.dispatchEvent=e=>{if(e.key==="Escape") closeEscapes++;};
  effortPicker.dispatchEvent=()=>{closeToggles++;effortOpen=!effortOpen;};
  effortPicker.click=()=>{closeClicks++;effortOpen=!effortOpen;};
  resetSlider(1,"row");
  check("slider High selection closes sticky popup using native trigger fallback",await effortFn.ensureHighReasoningEffort()&&effort==="high"&&!effortOpen&&sliderKeys===1&&closeEscapes===1&&closeToggles===2);
  effort="high";effortOpen=true;closeEscapes=0;closeToggles=0;
  check("High with open popup is not ready for sending",!effortFn.reasoningReady());
  check("Retry closes already-open High popup without another slider step",await effortFn.ensureHighReasoningEffort()&&!effortOpen&&closeEscapes===1&&closeToggles===1&&sliderKeys===1);
  effort="high";effortOpen=true;closeClicks=0;
  effortPicker.dispatchEvent=()=>{};
  check("trigger click fallback closes popup if Escape and pointerdown fail",await effortFn.ensureHighReasoningEffort()&&!effortOpen&&closeClicks===1);
  effortOpen=true;closeClicks=0;effortPicker.click=()=>{closeClicks++;};
  check("unclosable popup never reports send-ready",!await effortFn.ensureHighReasoningEffort()&&!effortFn.reasoningReady()&&effortOpen&&closeClicks===1);
  effortOpen=true;const previousId=effortMenu.id;effortMenu.id="unrelated";closeEscapes=0;closeClicks=0;
  check("already-open unrelated popup is not dismissed",!await effortFn.ensureHighReasoningEffort()&&closeEscapes===0&&closeClicks===0);
  effortMenu.id=previousId;
  effortBusy=true;closeEscapes=0;
  check("busy response prevents popup recovery",!await effortFn.ensureHighReasoningEffort()&&closeEscapes===0);effortBusy=false;
  effortOpen=true;closeToggles=0;
  effortMenu.dispatchEvent=()=>{effortPath="/c/foreign";};
  effortPicker.dispatchEvent=()=>{closeToggles++;effortOpen=false;};
  check("scope change during dismissal blocks success and subsequent toggle",!await effortFn.ensureHighReasoningEffort()&&closeToggles===0&&effortOpen);
  effortPath="/c/fixture";effortOpen=true;
  let loseHighOnce=true;
  effortMenu.dispatchEvent=()=>{effortOpen=false;if(loseHighOnce){loseHighOnce=false;effort="medium";}};
  effortPicker.dispatchEvent=oldPickerDispatch;effortPicker.click=oldPickerClick;
  resetSlider(1,"row");effortOpen=true;effort="high";sliderIndex=1;
  check("closing a menu that loses High reselects and verifies the live value",await effortFn.ensureHighReasoningEffort()&&effort==="high"&&!effortOpen);
  effortMenu.dispatchEvent=oldMenuDispatch;effortPicker.dispatchEvent=oldPickerDispatch;effortPicker.click=oldPickerClick;
  check("already closed High is immediately ready",await effortFn.ensureHighReasoningEffort()&&effortFn.reasoningReady());

  const scopeBarrierSource=extract(content,"  async function waitForActiveResponseScope(","  async function waitForResponseFinished(");
  const routeSource=extract(content,"  function draftSubmissionRouteMatches(","  async function migrateDraftScopeToConversation(");
  let routeScope="conversation:fixture-new",routePath="/g/g-p-test/c/fixture-new",scopeNow=0,scopeSwitchCount=0,scopeMode="complete";
  const scopeState={activeRunScope:"draft-tab:1",scopeKey:"draft-tab:1",leaseScope:"draft-tab:1",scopeSwitching:false,abort:false,userStopped:false};
  const scopeReceipt={scopeKey:"draft-tab:1",path:"/g/g-p-test/project",acceptedUserKey:"user:id:fixture"};
  const scopeContext={state:scopeState,location:{get pathname(){return routePath;}},getScopeKeyForLocation:()=>routeScope,isDraftScope:v=>String(v).startsWith("draft-tab:"),isConversationScope:v=>String(v).startsWith("conversation:"),projectSegment:p=>p.match(/\/g\/([^/]+)/)?.[1]||"",projectFromConversationPath:p=>p.match(/\/g\/([^/]+)\/c\//)?.[1]||"",sameProject:(a,b)=>!!a&&a===b,reportQueueWait:()=>{},Date:{now:()=>scopeNow},completedHandoffNeedsScopeReview:()=>false,switchQueueScopeIfNeeded:async()=>{scopeSwitchCount++;scopeState.scopeSwitching=true;},wait:async ms=>{scopeNow+=scopeMode==="sleep"?60000:ms;if((scopeMode==="complete"&&scopeNow>=450)||(scopeMode==="sleep"&&scopeNow>=60000)){scopeState.scopeKey=routeScope;scopeState.activeRunScope=routeScope;scopeState.leaseScope=routeScope;scopeState.scopeSwitching=false;}if(scopeMode==="stop")scopeState.userStopped=true;if(scopeMode==="lease-failed")scopeState.leaseInterrupted=true;if(scopeMode==="navigate")routeScope="conversation:foreign";}};
  const scopeFn=new Function(...Object.keys(scopeContext),routeSource+scopeBarrierSource+";return {waitForActiveResponseScope,draftSubmissionRouteMatches};")(...Object.values(scopeContext));
  const resetScope=()=>{Object.assign(scopeState,{activeRunScope:"draft-tab:1",scopeKey:"draft-tab:1",leaseScope:"draft-tab:1",scopeSwitching:false,abort:false,userStopped:false,leaseInterrupted:false,runStopCause:""});scopeNow=0;scopeSwitchCount=0;scopeMode="complete";routeScope="conversation:fixture-new";routePath="/g/g-p-test/c/fixture-new";};
  resetScope();check("accepted draft-to-conversation response waits for the full scope/lease transfer",await scopeFn.waitForActiveResponseScope(scopeReceipt)&&scopeSwitchCount===1&&!scopeState.abort&&scopeState.leaseScope===routeScope);
  resetScope();routePath="/g/g-p-other/c/fixture-new";check("unrelated project navigation aborts without migration",!await scopeFn.waitForActiveResponseScope(scopeReceipt)&&scopeState.runStopCause==="state-changed"&&scopeSwitchCount===0);
  resetScope();scopeMode="stop";check("manual Stop still interrupts migration wait",!await scopeFn.waitForActiveResponseScope(scopeReceipt)&&scopeState.userStopped);
  resetScope();scopeMode="sleep";check("hidden tab waking after 60 seconds recognizes completed transfer without pausing",await scopeFn.waitForActiveResponseScope(scopeReceipt)&&!scopeState.abort&&scopeState.leaseScope===routeScope);
  resetScope();scopeMode="lease-failed";check("actual lease failure interrupts migration wait",!await scopeFn.waitForActiveResponseScope(scopeReceipt)&&scopeState.leaseInterrupted);
  resetScope();scopeMode="navigate";check("navigation during migration aborts without sending",!await scopeFn.waitForActiveResponseScope(scopeReceipt)&&scopeState.abort);
  const recoveryCheck=new Function("getScopeKeyForLocation","draftSubmissionRouteMatches","acceptedSubmissionKey",extract(content,"  function canRecoverAcceptedMigration(","  async function recoverPreparedAfterManualSend(")+";return canRecoverAcceptedMigration;")(()=> "conversation:fixture-new",receipt=>receipt.scopeKey==="draft-tab:1",item=>item.fixtureKey);
  const migrated={scopeKey:"conversation:fixture-new",pausedReason:"error",lastFailureCode:"state-changed",queue:[{status:"awaiting-response",repeatRemaining:"unlimited",fixtureKey:"accepted",submission:{scopeKey:"draft-tab:1",acceptedUserKey:"accepted"}}]};
  check("old transfer timeout recovers exact accepted receipt without changing Unlimited",recoveryCheck(migrated)&&migrated.queue[0].repeatRemaining==="unlimited"&&migrated.queue[0].status==="awaiting-response");
  check("migration auto recovery rejects user Stop, other errors, foreign scope and uncertain receipt",[ {...migrated,userStopped:true},{...migrated,lastFailureCode:"queue-error"},{...migrated,scopeKey:"conversation:other"},{...migrated,queue:[{...migrated.queue[0],fixtureKey:"different"}]},{...migrated,queue:[{...migrated.queue[0],status:"uncertain"}]} ].every(v=>!recoveryCheck(v)));
  check("normal new chat route is supported",scopeFn.draftSubmissionRouteMatches({scopeKey:"draft-tab:1",path:"/"},routeScope,"/c/fixture-new"));
  const stopState={queue:[{}],runStopCause:"state-changed",userStopped:false};
  const stopFn=new Function("state","normalizeLeaseFailure","captureQueueDiagnostic","showToast","tr",extract(content,"  function reportQueueStopped(","  async function startQueue(")+";return reportQueueStopped;")(stopState,x=>x,()=>{},()=>{},(_z,en)=>en);
  stopFn();check("unexpected abort is an error not user Stop",stopState.pausedReason==="error"&&stopState.lastFailureCode==="state-changed");
  stopState.userStopped=true;stopFn();check("explicit Stop remains stopped",stopState.pausedReason==="stopped"&&!stopState.lastFailureCode);
  const migrationBg=extract(bg,"  const QUEUE_LEASE_TTL_MS", "  function claimLegacyQueue(");
  let migrationStore={};
  const migrationApi={storage:{local:{get:async()=>JSON.parse(JSON.stringify(migrationStore)),set:async v=>{migrationStore={...migrationStore,...JSON.parse(JSON.stringify(v))};}},session:{get:async()=>({})}}};
  const migrationFn=new Function("api",migrationBg+";return {acquireQueueLease,saveQueueUnderLease,transferQueueLease};")(migrationApi);
  const migrationTab={tab:{id:17}},migrationFrom="draft-tab:17",migrationTo="conversation:migrate-fixture";
  const migrationOldKey="cqs_queue_sender_state_v5:"+encodeURIComponent(migrationFrom),migrationNewKey="cqs_queue_sender_state_v5:"+encodeURIComponent(migrationTo);
  const migrationLease=await migrationFn.acquireQueueLease({scopeKey:migrationFrom},migrationTab);
  const migrationQueue=[{id:"first",text:"fixture",status:"awaiting-response",repeatRemaining:7,submission:{acceptedUserKey:"user:id:fixture"}},{id:"second",status:"pending",repeatRemaining:"unlimited"}];
  const migrationSource={scopeKey:migrationFrom,queue:migrationQueue,newConversationMessage:"handoff",queueStartAt:0};
  const migrationTarget={...migrationSource,scopeKey:migrationTo};
  await migrationFn.saveQueueUnderLease({scopeKey:migrationFrom,token:migrationLease.token,snapshot:migrationSource},migrationTab);
  migrationStore[migrationNewKey]={scopeKey:migrationTo,queue:[{id:"foreign"}]};
  check("occupied conversation cannot be overwritten",!(await migrationFn.transferQueueLease({fromScopeKey:migrationFrom,toScopeKey:migrationTo,token:migrationLease.token,snapshot:migrationTarget},migrationTab)).ok&&migrationStore[migrationOldKey].queue.length===2);
  delete migrationStore[migrationNewKey];
  check("changed snapshot cannot retire source",!(await migrationFn.transferQueueLease({fromScopeKey:migrationFrom,toScopeKey:migrationTo,token:migrationLease.token,snapshot:{...migrationTarget,queue:migrationQueue.slice(0,1)}},migrationTab)).ok);
  check("queue, accepted receipt and lease migrate in one storage mutation",(await migrationFn.transferQueueLease({fromScopeKey:migrationFrom,toScopeKey:migrationTo,token:migrationLease.token,snapshot:migrationTarget},migrationTab)).ok&&migrationStore[migrationOldKey]===null&&migrationStore[migrationNewKey].queue[0].repeatRemaining===7&&migrationStore[migrationNewKey].queue[1].repeatRemaining==="unlimited"&&migrationStore.cqs_queue_sender_session_leases_v1.leases[migrationTo].token===migrationLease.token);
  check("old lease cannot write after migration",!(await migrationFn.saveQueueUnderLease({scopeKey:migrationFrom,token:migrationLease.token,snapshot:migrationSource},migrationTab)).ok);

  const prepSource=extract(content,"  async function waitForPreparedSendControl(","  async function adoptPreparedSubmission(");
  let prepTick=0,prepDraft="continue",prepValid=true,prepAccepted=false,prepWaitLimit=0,prepStopped=false,prepReason="";
  const prepButton={isConnected:true};
  const prepItem={status:"prepared",text:"continue",submission:{prepared:true}};
  const prepCtx={throwIfConversationLimit:()=>{},preparedSubmissionAccepted:()=>prepAccepted,preparedViewMatches:()=>prepValid,
    getComposerInput:()=>({}),normalizeText:v=>String(v||"").trim(),getComposerText:()=>prepDraft,ownsPreparedComposer:()=>prepDraft==="continue",
    getConversationWaitReason:()=>"",getSendButton:ready=>prepTick>=80||!ready?prepButton:null,
    reportQueueWait:r=>{prepReason=r;},waitFor:async(fn,limit)=>{prepWaitLimit=limit;for(prepTick=0;prepTick<100;prepTick++){if(prepStopped)throw Error("stop");const result=fn();if(result)return result;}throw Error("fixture exhausted");}};
  const prepWait=new Function(...Object.keys(prepCtx),prepSource+";return waitForPreparedSendControl;")(...Object.values(prepCtx));
  check("prepared Send can recover after more than 15 seconds without replay",await prepWait(prepItem)===prepButton&&prepTick===82&&prepWaitLimit===Infinity);
  prepDraft="changed";let prepRejected=false;try{await prepWait(prepItem)}catch(e){prepRejected=/draft was changed/.test(e.message)}check("changed draft remains protected",prepRejected);
  prepDraft="continue";prepValid=false;prepRejected=false;try{await prepWait(prepItem)}catch(e){prepRejected=/view state changed/.test(e.message)}check("changed conversation remains protected",prepRejected);
  prepAccepted=true;check("manual acceptance exits pre-click wait without another click",await prepWait(prepItem)===true);prepAccepted=false;prepValid=true;
  prepStopped=true;prepRejected=false;try{await prepWait(prepItem)}catch(e){prepRejected=e.message==="stop"}check("manual stop interrupts indefinite wait",prepRejected);prepStopped=false;
  let recoveryOwns=true,recoveryReady=true,recoverySend=true;
  const timeoutRecovery=new Function("ownsPreparedComposer","isConversationReadyToSubmit","getSendButton",extract(content,"  function canRecoverPreparedTimeout(","  async function recoverPreparedAfterManualSend(")+";return canRecoverPreparedTimeout;")(()=>recoveryOwns,()=>recoveryReady,()=>recoverySend);
  const pausedTimeout={queue:[prepItem],pausedReason:"error",lastFailureCode:"send-control-timeout"};
  check("old pre-click timeout can recover only when Send is ready",timeoutRecovery(pausedTimeout));
  recoverySend=false;check("disabled Send does not auto resume",!timeoutRecovery(pausedTimeout));recoverySend=true;
  recoveryOwns=false;check("foreign draft cannot auto resume",!timeoutRecovery(pausedTimeout));recoveryOwns=true;
  check("manual stops and uncertain submissions never auto resume",!timeoutRecovery({...pausedTimeout,userStopped:true})&&!timeoutRecovery({...pausedTimeout,queue:[{status:"uncertain"}]})&&!timeoutRecovery({...pausedTimeout,pausedReason:"stopped"}));
  check("scheduled send retains finite deadline",extract(content,"  async function sendScheduledText(","  async function waitForPreparedSendControl(").includes("15000"));
  check("native completion guard remains intact",content.includes("assistantProgressSeen && !reason && getAssistantCompletionControl()"));

  const standaloneJournal={id:"plain",scope:"conversation:abcdefgh",project:"standalone",sourcePath:"/c/abcdefgh",createdAt:Date.now(),navigationIntent:true,standaloneConfirmed:true};
  const standaloneHelpers=new Function("normalizeRepeatRemaining",extract(content,"  function projectSegment(","  function renderRolloverSettings(")+";return {validRolloverJournal,isVerifiedProjectDraft,rolloverProjectPath,planRollover};")(v=>v==="unlimited"?v:v||1);
  check("bare conversation requires explicit standalone consent",!standaloneHelpers.validRolloverJournal({...standaloneJournal,standaloneConfirmed:false})&&standaloneHelpers.validRolloverJournal(standaloneJournal));
  check("standalone continuation goes only to home",standaloneHelpers.rolloverProjectPath(standaloneJournal)==="/"&&standaloneHelpers.isVerifiedProjectDraft("/","standalone")&&!standaloneHelpers.isVerifiedProjectDraft("/g/g-p-test/project","standalone"));
  check("standalone marker cannot authorize unrelated source",!standaloneHelpers.validRolloverJournal({...standaloneJournal,scope:"conversation:other123"})&&!standaloneHelpers.validRolloverJournal({...standaloneJournal,sourcePath:"/g/g-p-test/c/abcdefgh"}));
  const uncertainReceipt={acceptedUserKey:"user:id:fixture",prepared:false,scopeKey:"conversation:abcdefgh",path:"/c/abcdefgh"};
  const standalonePlan=standaloneHelpers.planRollover({rolloverId:"plain",pausedReason:"error",newConversationMessage:"handoff",standaloneRolloverConfirmed:true,queue:[{id:"r",text:"continue",status:"uncertain",repeatRemaining:"unlimited",submission:uncertainReceipt}]},"plain","draft-tab:1");
  check("unlimited survives standalone transfer and unresolved receipt stays in source",standalonePlan.source.queue[0].submission===uncertainReceipt&&standalonePlan.source.queue[0].repeatRemaining===1&&standalonePlan.target.queue[0].text==="handoff"&&standalonePlan.target.queue[1].repeatRemaining==="unlimited"&&standalonePlan.target.standaloneRolloverConfirmed);
  let exact=true,complete=true,busy=false,sameOwner=true,consumed=0;
  const owner={},otherOwner={};
  const limitedState={queue:[{status:"awaiting-response",id:"r",submission:uncertainReceipt}]};
  const limitedCtx={state:limitedState,acceptedSubmissionKey:()=>exact?"user:id:fixture":"",isConversationViewCurrent:()=>true,getNativeStopButton:()=>false,getStreamingIndicator:()=>false,getActiveWorkIndicator:()=>busy,getActiveDictationControl:()=>false,getTranscriptionIndicator:()=>false,getLatestUserTurn:()=>({closest:()=>owner}),getLatestAssistantTurn:()=>({closest:()=>sameOwner?owner:otherOwner}),getModernTurnEvidence:()=>({complete}),consumeCompletedRepeat:()=>{consumed++;},syncRunTotal:()=>{}};
  const limitedFn=new Function(...Object.keys(limitedCtx),extract(content,"  function lengthLimitedHeadCompleted(","  function reportQueueStopped(")+";return {lengthLimitedHeadCompleted,reconcileLengthLimitedHead};")(...Object.values(limitedCtx));
  limitedFn.reconcileLengthLimitedHead();check("exact completed accepted attempt retires one repeat",consumed===1);
  exact=false;limitedFn.reconcileLengthLimitedHead();check("unverified attempt retains receipt and is not consumed",consumed===1&&limitedState.queue[0].status==="uncertain"&&limitedState.queue[0].submission===uncertainReceipt);
  exact=true;complete=false;check("incomplete response cannot be retired",!limitedFn.lengthLimitedHeadCompleted(limitedState.queue[0]));complete=true;
  busy=true;check("busy response cannot be retired",!limitedFn.lengthLimitedHeadCompleted(limitedState.queue[0]));busy=false;
  sameOwner=false;check("old response cannot retire a new prompt",!limitedFn.lengthLimitedHeadCompleted(limitedState.queue[0]));
  check("manual consent cannot be invoked by automatic retry",content.includes("retryConversationRollover(true)")&&content.includes('if (!manual) {blockRollover("source-project-unverified");return;}'));
  check("background validates standalone consent in both journal and durable source",bg.includes('journal.standaloneConfirmed===true')&&bg.includes('standalone&&source.standaloneRolloverConfirmed!==true')&&bg.includes('origin+(standalone?"/":'));

  {
  const editorSource=extract(content,"  function plainEditorText(","  function clearComposerText(");
  const tn=v=>({nodeType:3,nodeValue:v});
  const el=(tag,children=[],attrs={})=>({nodeType:1,tagName:tag,childNodes:children,children:children.filter(n=>n.nodeType===1),getAttribute:k=>attrs[k]??null,classList:{contains:k=>attrs.class===k}});
  const p=(...children)=>el("P",children);
  const editor=el("DIV",[p(tn("Merge develop")),p(tn("Commit and push"))]);
  editor.matches=()=>true;editor.innerText="Merge developCommit and push";editor.textContent=editor.innerText;editor.isConnected=true;
  let inserted=0,pasted=0,mode="handled";
  const ctx={getComposerInput:()=>editor,normalizeText:v=>String(v||"").replace(/\s+/g," ").trim(),
    tr:(_z,en)=>en,window:{getSelection:()=>({removeAllRanges(){},addRange(){}})},document:{createRange:()=>({selectNodeContents(){}}),execCommand:()=>{inserted++;}},
    DataTransfer:class{setData(k,v){this.v=v;}getData(){return this.v;}},ClipboardEvent:class{constructor(type,init){Object.assign(this,init);this.type=type;this.defaultPrevented=false;}},
    InputEvent:class{constructor(type,init){Object.assign(this,init);this.type=type;}}};
  editor.focus=()=>{};
  editor.dispatchEvent=e=>{if(e.type==="paste"){pasted++;if(mode==="handled"){e.defaultPrevented=true;return false;}if(mode==="partial"){editor.childNodes=[p(tn("part"))];return true;}}return true;};
  const f=new Function(...Object.keys(ctx),editorSource+";return {plainEditorText,getComposerText,setComposerText,composerMismatchDiagnostic};")(...Object.values(ctx));
  check("adjacent editor paragraphs retain a separator",f.getComposerText()==="Merge develop\nCommit and push");
  check("inline formatting does not add spaces",f.plainEditorText(el("DIV",[p(tn("a"),el("STRONG",[tn("b")]),tn("c"))]))==="abc");
  check("hard break and empty paragraph preserved",f.plainEditorText(el("DIV",[p(tn("a"),el("BR"),tn("b")),p(el("BR",[],{class:"ProseMirror-trailingBreak"})),p(tn("c"))]))==="a\nb\n\nc");
  check("unknown editor widgets do not silently vanish",f.plainEditorText(el("DIV",[el("IMG")]))===null&&f.plainEditorText(el("DIV",[el("SPAN",[tn("chip")],{contenteditable:"false"})]))===null);
  f.setComposerText("one\ntwo");check("multiline plain text uses exactly one native transaction",pasted===0&&inserted===1);
  f.setComposerText("");check("clear uses exactly one native transaction",pasted===0&&inserted===2);
  editor.childNodes=[p(tn("part"))];
  const report=f.composerMismatchDiagnostic("secret handoff\nline");
  check("draft comparison contains counts but no prompt text",report.firstDifference>=0&&report.expected.lines===2&&!JSON.stringify(report).includes("secret handoff")&&!JSON.stringify(report).includes('"part"'));
  check("composer-draft recovery requires exact owned draft",content.includes('["send-control-timeout","composer-draft"].includes(value.lastFailureCode)')&&extract(content,"  function canRecoverPreparedTimeout(","  async function recoverPreparedAfterManualSend(").includes("ownsPreparedComposer(head)&&isConversationReadyToSubmit()"));
  check("native click still follows durable sending marker",content.includes('item.status="sending";\n    if (!(await storageSet(state)))')&&content.includes('assertReadyForSubmission(snapshot,item.text,item);'));
  }

  {
    const code=extract(bg,"  const QUEUE_LEASE_TTL_MS","  function claimLegacyQueue(");
    let store={},ownerMode="same";
    const api={storage:{local:{get:async()=>JSON.parse(JSON.stringify(store)),set:async v=>{store={...store,...JSON.parse(JSON.stringify(v))};}},session:{get:async()=>({})}},tabs:{get:async id=>{
      if(ownerMode==="closed")throw Error("Invalid tab ID: "+id);
      if(ownerMode==="permission")throw Error("Access denied");
      return {id,url:ownerMode==="same"?"https://chatgpt.com/c/fixture-owner":"https://chatgpt.com/c/fixture-other"};
    }}};
    // Use Node's URL normally; a minimal parser is sufficient for the two
    // fixed HTTPS fixture URLs when running the targeted test in an isolate.
    const fixtureURL=typeof URL==="function"?URL:class{constructor(value){const m=/^(https:\/\/[^/]+)(\/.*)$/.exec(value);if(!m)throw Error("url");this.origin=m[1];this.pathname=m[2];}};
    const locks=new Function("api","URL",code+";return {acquireQueueLease,renewQueueLease,saveQueueUnderLease};")(api,fixtureURL);
    const a={tab:{id:51}},b={tab:{id:52}},scope="conversation:fixture-owner",other="conversation:fixture-other";
    const first=await locks.acquireQueueLease({scopeKey:scope},a);
    const separate=await locks.acquireQueueLease({scopeKey:other},b);
    check("independent conversations remain independently owned",first.ok&&separate.ok&&first.token!==separate.token);
    let denied=await locks.acquireQueueLease({scopeKey:scope},b);
    check("real conflict identifies owner tab and same scope",!denied.ok&&denied.reason==="owned-by-another-tab"&&denied.ownerTabId===51&&denied.ownerState==="open-same-scope"&&denied.ownerRemainingMs>0);
    ownerMode="other";denied=await locks.acquireQueueLease({scopeKey:scope},b);
    check("live owner on another route is not stolen during possible transfer",!denied.ok&&denied.ownerState==="open-other-route");
    ownerMode="permission";denied=await locks.acquireQueueLease({scopeKey:scope},b);
    check("owner inspection failure remains fail closed",!denied.ok&&denied.ownerState==="unknown");
    ownerMode="closed";const next=await locks.acquireQueueLease({scopeKey:scope},b);
    check("confirmed closed owner is reclaimed with fresh token",next.ok&&next.recoveredClosedOwner&&next.token!==first.token);
    check("closed former owner cannot renew or overwrite successor",!(await locks.renewQueueLease({scopeKey:scope,token:first.token},a)).ok&&!(await locks.saveQueueUnderLease({scopeKey:scope,token:first.token,snapshot:{scopeKey:scope,queue:[]}},a)).ok);
    check("other conversation lock unchanged by recovery",store.cqs_queue_sender_session_leases_v1.leases[other].token===separate.token);
    const clientSource=extract(content,"  function leaseAttemptSummary(","  async function acquireQueueLease(");
    const client=new Function("normalizeLeaseFailure","isDraftScope",clientSource+";return {leaseFailureMessage,leaseAttemptSummary};")(x=>x,s=>s.startsWith("draft-tab:"));
    check("runtime disconnect is never described as another tab",client.leaseFailureMessage({reason:"runtime-disconnected"}).includes("Reload")&&!client.leaseFailureMessage({reason:"runtime-disconnected"}).includes("Another tab"));
    check("storage failure has its own reason",client.leaseFailureMessage({reason:"lease-storage-unavailable"}).includes("lease-storage-unavailable"));
    check("actual ownership error gives tab ID and expiry",client.leaseFailureMessage({reason:"owned-by-another-tab",ownerTabId:51,ownerState:"open-other-route",ownerRemainingMs:15000}).includes("tab ID 51")&&client.leaseFailureMessage({reason:"owned-by-another-tab",ownerRemainingMs:15000}).includes("15s"));
    const summary=client.leaseAttemptSummary({ownerTabId:51,ownerState:"open-other-route",ownerRemainingMs:9000,token:"secret",url:"https://private.example"},"conversation:secret","owned-by-another-tab");
    check("lease diagnostics contain no token, URL or conversation identifier",!JSON.stringify(summary).includes("secret")&&!JSON.stringify(summary).includes("private.example"));
    check("manual stale retry records and reports exact acquire failure",content.includes('captureQueueDiagnostic("queue-lock-acquire-failed",reason,"acquire-lease")')&&extract(content,"  async function retryStalePrepared(","  function acceptedPromptTextMatches(").includes("leaseFailureMessage(lease)"));
  }

  {
    const code=extract(content,"  function plainEditorText(","  function composerMismatchDiagnostic(");
    const original="0123456789alpha\nbeta\ngamma\nend";
    const editor={matches:()=>true,childNodes:[{nodeType:8}],innerText:"0123456789 alpha beta gamma end",textContent:original,querySelector:()=>null};
    const norm=v=>String(v||"").replace(/\s+/g," ").trim();
    const match=new Function("getComposerInput","normalizeText",code+";return composerComparisonMethod;")(()=>editor,norm);
    check("Firefox raw matches but rendered separators differ",match(original)==="raw-with-rendered-whitespace-check");
    editor.innerText="0123456789 alpha beta gamma WRONG";check("different visible letters still block Send",!match(original));
    editor.innerText="0123456789 alpha beta gamma end";editor.textContent="0123456789alphabeta gamma end";check("raw word boundaries must match",!match(original));
    editor.textContent=original;editor.querySelector=()=>({});check("embedded attachments cannot use raw fallback",!match(original));
    editor.querySelector=()=>null;editor.innerText="";editor.textContent=original;check("raw fallback cannot ignore hidden text",!match(original));
    // notc/nott2: exact normalized raw and rendered text, but a
    // non-editable inline decoration prevents structured serialization.
    const textNode=v=>({nodeType:3,nodeValue:v});
    const decoration=(tag="SPAN",txt="",attrs={})=>({nodeType:1,tagName:tag,innerText:txt,textContent:txt,childNodes:txt?[textNode(txt)]:[],attributes:Object.keys(attrs).map(name=>({name})),getAttribute:k=>attrs[k]??null,querySelector:()=>null});
    let widget=decoration(),payload=null;
    editor.querySelector=selector=>selector.includes("img,video")?payload:null;
    editor.querySelectorAll=()=>widget?[widget]:[];
    editor.innerText="0123456789alpha beta gamma end";editor.textContent=original;
    check("both exact text representations permit an empty noneditable decoration",match(original)==="dual-text-with-empty-decorations");
    editor.innerText="0123456789 alpha beta gamma end";check("decoration exception requires both normalized texts",!match(original));editor.innerText=original;
    widget=decoration("SPAN","attachment");check("nonempty widget cannot be ignored",!match(original));
    widget=decoration("CUSTOM-CHIP");check("unknown custom widget cannot be ignored",!match(original));
    widget=decoration("SPAN","",{role:"button"});check("interactive decoration cannot be ignored",!match(original));
    widget=decoration("SPAN","",{"aria-label":"file"});check("labelled widget cannot be ignored",!match(original));
    widget=decoration("SPAN","",{"data-upload-id":"id"});check("empty upload widget cannot be ignored",!match(original));
    widget=decoration();widget.childNodes=[decoration("A")];check("nested link widget cannot be ignored",!match(original));
    widget=decoration();payload={tagName:"IMG"};check("attachment still blocks exact dual text",!match(original));payload=null;
    widget=decoration();editor.innerText=original+" changed";check("user editing still blocks Send",!match(original));editor.innerText=original;
    check("corrected matcher accepts owned exact Start with empty decoration",match(original)==="dual-text-with-empty-decorations");
    // snt.json: a textless SVG caused the old blanket payload check to fail.
    const svgNode=(tag,children=[],attrs={})=>({nodeType:1,tagName:tag,namespaceURI:"http://www.w3.org/2000/svg",childNodes:children,children:children.filter(x=>x.nodeType===1),textContent:children.map(x=>x.textContent||x.nodeValue||"").join(""),attributes:Object.entries(attrs).map(([name,value])=>({name,value})),getAttribute:k=>attrs[k]??null,querySelector:()=>null});
    const path=svgNode("path",[],{d:"M1 1L3 3",fill:"currentColor"});
    let svg=svgNode("svg",[svgNode("g",[path])],{"aria-hidden":"true",viewBox:"0 0 16 16"});
    widget=null;
    editor.querySelectorAll=selector=>selector==="svg"?(svg?[svg]:[]):(widget?[widget]:[]);
    editor.innerText=original.replace(/\n/g," ");editor.textContent=original;
    check("snt.json exact raw and rendered text passes with inline SVG icon",match(original)==="dual-text-with-empty-decorations");
    widget=decoration();widget.childNodes=[svg];check("geometric SVG in noneditable wrapper is accepted",match(original)==="dual-text-with-empty-decorations");widget=null;
    editor.innerText="0123456789 alpha beta gamma end";check("SVG does not weaken exact word boundary checks",!match(original));editor.innerText=original;
    const icon=svg;
    for(const tag of ["image","foreignObject","text","use","script","a","animate"]) {
      svg=svgNode("svg",[svgNode(tag)]);
      check("semantic or embedded SVG "+tag+" blocked",!match(original));
    }
    svg=svgNode("svg",[path],{role:"button"});check("interactive SVG blocked",!match(original));
    svg=svgNode("svg",[path],{"aria-label":"file"});check("labelled SVG blocked",!match(original));
    svg=svgNode("svg",[path],{"data-attachment-id":"id"});check("attachment SVG blocked",!match(original));
    svg=svgNode("svg",[svgNode("path",[],{fill:"url(https://example.invalid/a)"})]);check("external SVG resource blocked",!match(original));
    svg=svgNode("svg",[svgNode("path",[],{onclick:"x()"})]);check("SVG event handler blocked",!match(original));
    svg=icon;payload={tagName:"IMG"};check("an SVG icon cannot hide another attachment",!match(original));payload=null;
    check("exact SVG icon draft is again eligible",match(original)==="dual-text-with-empty-decorations");
    check("same matcher used for prepared retry and final click",content.includes("preparedViewMatches(item, true) && composerTextMatches(item.text)")&&content.includes("return !draft || composerTextMatches(item.text)")&&content.includes("if (!composerTextMatches(expectedText))"));
    const user={id:"first"},other={id:"other"},state={rolloverDraft:{id:"continuation"}};
    let verified=user;
    const bind=new Function("state","getTurnIdentity","isConversationScope","rolloverFirstPrompt",extract(content,"  function bindAcceptedHandoff(","  function preparedSubmissionAccepted(")+";return bindAcceptedHandoff;")(state,u=>u===user?"user:virtual:1:ab:2:cd":"user:virtual:1:ef:2:gh",s=>s.startsWith("conversation:"),()=>verified);
    const handoff={id:"rollover-continuation",kind:"rollover",status:"prepared",text:original,repeatRemaining:1,submission:{scopeKey:"draft-tab:51",path:"/",prepared:true}};
    check("manual first send binds accepted receipt to new conversation",bind(handoff,user,"conversation:abcdefgh","/c/abcdefgh")&&handoff.status==="awaiting-response"&&handoff.submission.scopeKey==="conversation:abcdefgh"&&handoff.submission.path==="/c/abcdefgh"&&handoff.submission.acceptedUserKey==="user:virtual:1:ab:2:cd"&&handoff.repeatRemaining===1);
    check("following queue is not blocked by stale handoff marker",state.rolloverDraft.acceptedUserKey===handoff.submission.acceptedUserKey);
    verified=other;check("wrong accepted turn cannot be bound",!bind(handoff,user,"conversation:abcdefgh","/c/abcdefgh"));
    check("manual retry enters leased reconciliation even if first prompt already matches",content.includes('state.queue[0]?.kind==="rollover" && ["prepared","uncertain"].includes(state.queue[0]?.status)')&&extract(content,"  async function retryStalePrepared(","  function acceptedPromptTextMatches(").includes("bindAcceptedHandoff(item,first,scope,location.pathname)"));
    check("automatic handoff recovery requires exact accepted text",extract(content,"  function matchingAcceptedHandoff(","  async function recoverPreparedAfterManualSend(").includes("acceptedPromptTextMatches(user,item.text)"));
    check("standalone marker and reload receipt survive route migration",content.includes('marker.project==="standalone"?project==="standalone"')&&content.includes('acceptedUserKey:getTurnIdentity(first,"user")'));
  }

  {
    const helperSource=extract(content,"  function markVerifiedHandoff(","  function rememberRolloverAcceptance(");
    const helper=new Function("isConversationScope",helperSource+";return {markVerifiedHandoff,retireCompletedHandoff};")(s=>s.startsWith("conversation:"));
    const first={id:"rollover-case1",kind:"rollover",status:"awaiting-response",submission:{acceptedUserKey:"user:id:fixture:1:aa"}};
    const next={id:"repeat",kind:"",status:"pending",repeatRemaining:"unlimited"};
    const marker={id:"case1",acceptedUserKey:""};
    const fixture={queue:[first,next],rolloverDraft:{...marker},scopeKey:"conversation:abcdefgh"};
    const outcome={submitted:true,completed:true};
    check("late accepted native receipt updates the exact handoff marker",helper.markVerifiedHandoff(fixture,first,first.submission.acceptedUserKey)&&fixture.rolloverDraft.acceptedUserKey===first.submission.acceptedUserKey);
    check("existing acceptance cannot be replaced by a different turn",!helper.markVerifiedHandoff(fixture,first,"user:id:other:1:bb"));
    fixture.rolloverDraft={...marker};
    check("completed handoff clears an unpopulated marker before next send",helper.retireCompletedHandoff(fixture,first,outcome,fixture.scopeKey)&&fixture.rolloverDraft===null&&fixture.queue[1].repeatRemaining==="unlimited");
    fixture.rolloverDraft={...marker};
    check("unfinished response keeps the handoff guard",!helper.retireCompletedHandoff(fixture,first,{submitted:true,completed:false},fixture.scopeKey)&&fixture.rolloverDraft.id==="case1");
    check("unrelated row or scope cannot clear marker",!helper.retireCompletedHandoff(fixture,next,outcome,fixture.scopeKey)&&!helper.retireCompletedHandoff(fixture,first,outcome,"conversation:other123"));
    fixture.rolloverDraft={id:"different",acceptedUserKey:""};
    check("foreign marker cannot be accepted or retired",!helper.markVerifiedHandoff(fixture,first,first.submission.acceptedUserKey)&&!helper.retireCompletedHandoff(fixture,first,outcome,fixture.scopeKey));
    const run=extract(content,"  async function startQueue(","  let scheduled = false;");
    const guard='throw new Error("Continuation handoff not yet verified; ordinary queue send blocked")';
    const block=run.slice(run.indexOf("if (outcome.submitted && outcome.completed)"),run.indexOf("if (!outcome.completed || state.abort)"));
    check("retire marker and consume repeat before durable save",block.indexOf("retireCompletedHandoff(")<block.indexOf("consumeCompletedRepeat(")&&block.indexOf("consumeCompletedRepeat(")<block.indexOf("await storageSet(state)")&&run.includes(guard));
    check("optional completion callback occurs after durable save and cannot stop run",block.indexOf("await storageSet(state)")<block.indexOf("onQueueItemCompleted")&&block.includes(".catch(()=>{})")&&block.includes("catch (_) {}"));
    const migration=extract(content,"  async function migrateDraftScopeToConversation(","  async function switchQueueScopeIfNeeded(");
    check("both migration paths synchronize acceptance before serialization",migration.split("markVerifiedHandoff(state,head,accepted)").length===3&&migration.indexOf("markVerifiedHandoff(state,head,accepted)")<migration.indexOf("await storageSet(state,oldScopeKey)"));
    const classify=new Function(extract(content,"  function safeFailureCode(","  function getConversationWaitReason(")+";return classifyQueueError;")();
    check("guard and completion failures have distinct diagnostics",classify(Error("Continuation handoff not yet verified; ordinary queue send blocked"),"")==="handoff-unverified"&&classify(Error("Continuation handoff differs from saved Start new conversation message; send blocked"),"")==="handoff-text-mismatch"&&classify(Error("Completed repetition could not be saved; queue paused"),"")==="completion-save-failed");
  }

  {
    const code=extract(content,"  function reloadRecoveryFirstPrompt(","  async function recoverRolloverDraftAfterReload(");
    const marker={id:"fix",scope:"conversation:source123",sourcePath:"/g/g-p-abc/c/source123",project:"g-p-abc",createdAt:1};
    const head={id:"rollover-fix",kind:"rollover",text:"handoff",status:"prepared",submission:{prepared:true}};
    const next={id:"next",text:"continue",repeatRemaining:"unlimited",status:"pending"};
    const draft={scopeKey:"draft-tab:1",rolloverDraft:marker,queue:[head,next]};
    const user={},scope="conversation:target123",path="/g/g-p-abc/c/target123";
    let count=1,match=true,key="user:id:accepted:1:ab",composer="";
    const ctx={validRolloverJournal:m=>m?.id==="fix",isConversationScope:s=>s.startsWith("conversation:"),getConversationId:p=>p.split("/").at(-1),isStandaloneConversationPath:()=>false,
      sameProject:(a,b)=>a===b,projectFromConversationPath:p=>p.split("/")[2],normalizeText:v=>String(v||"").trim(),getComposerText:()=>composer,
      getConversationTurns:()=>Array.from({length:count},()=>({role:"user",node:user})),getTurnIdentity:()=>key,acceptedPromptTextMatches:()=>match,
      planRollover:(s,id,d)=>({source:{...s,queue:[]},target:{...s,queue:[head,next],scopeKey:d}})};
    const f=new Function(...Object.keys(ctx),code+";return {reloadRecoveryFirstPrompt,reloadRecoveryPlan};")(...Object.values(ctx));
    check("same-tab staged draft recovers exact accepted native prompt",f.reloadRecoveryFirstPrompt(marker,head,path,scope)?.exact===true);
    match=false;check("format mismatch offers review but is not automatic proof",f.reloadRecoveryFirstPrompt(marker,head,path,scope)?.exact===false);
    check("stored accepted identity can reconcile formatting difference",f.reloadRecoveryFirstPrompt({...marker,acceptedUserKey:key},head,path,scope)?.exact===true);
    check("different accepted identity rejects recovery",!f.reloadRecoveryFirstPrompt({...marker,acceptedUserKey:"user:id:other"},head,path,scope));
    count=2;check("multiple user turns cannot be adopted",!f.reloadRecoveryFirstPrompt(marker,head,path,scope));count=1;
    check("wrong project or source conversation cannot be adopted",!f.reloadRecoveryFirstPrompt(marker,head,"/g/g-p-other/c/target123",scope)&&!f.reloadRecoveryFirstPrompt(marker,head,marker.sourcePath,marker.scope));
    composer="unrelated";check("nonempty composer prevents recovery",!f.reloadRecoveryFirstPrompt(marker,head,path,scope));composer="";
    const p=f.reloadRecoveryPlan(draft,marker,scope,path,false);
    check("draft recovery clones receipt and preserves unlimited repetitions",p.target.queue[0]!==head&&p.target.queue[0].submission!==head.submission&&p.target.queue[1].repeatRemaining==="unlimited");
    const source={scopeKey:marker.scope,rolloverId:marker.id,failureCode:"conversation-length-limit",queue:[next]};
    check("pending journal must match exact durable source transaction",!!f.reloadRecoveryPlan(source,marker,scope,path,true)&&!f.reloadRecoveryPlan({...source,rolloverId:"different"},marker,scope,path,true));
    const recovery=extract(content,"  async function recoverRolloverDraftAfterReload(","  async function checkRolloverRecovery(");
    check("uncommitted journal or unmatched text requires explicit user approval",recovery.includes("if(!manual&&(fromJournal||!acceptedPromptTextMatches(")&&recovery.includes("if(manual&&!window.confirm("));
    check("recovery rereads both scopes under locks and saves accepted receipt without resend",recovery.includes("JSON.stringify(latest)!==JSON.stringify(source)")&&recovery.includes('head.status="awaiting-response"')&&recovery.includes("await (firefoxApi||chromeApi).storage.local.set(writes)")&&!recovery.includes("send.click("));
  }

  {
    const evidenceSource=extract(content,"  function acceptedPromptTextMatches(","  // For the first handoff");
    const norm=v=>String(v||"").replace(/\s+/g," ").trim();
    const match=new Function("normalizeText",evidenceSource+";return acceptedPromptTextEvidence;")(norm);
    const tone={innerText:"start new conversation",textContent:"start new conversation"};
    const wrapper={innerText:"start new conversation Copy message",textContent:"start new conversationCopy message",querySelectorAll:s=>s.includes("text-tone")?[tone]:[],querySelector:()=>null};
    check("modern user text-tone body matches despite copy control",match(wrapper,"start new conversation").matched);
    check("different message content rejected",!match(wrapper,"another message").matched);
    wrapper.querySelectorAll=s=>s.includes("text-tone")?[tone,{innerText:"additional",textContent:"additional"}]:[];
    check("multiple sibling bodies cannot be selected by partial match",!match(wrapper,"start new conversation").matched);
    wrapper.querySelectorAll=()=>[];wrapper.querySelector=()=>({});
    wrapper.cloneNode=()=>({querySelectorAll:()=>[{remove(){}}],textContent:"start new conversation"});
    check("native action regions excluded from detached clone",match(wrapper,"start new conversation").method==="user-wrapper-without-actions-raw");
    check("diagnostic excludes message text",!JSON.stringify(match(wrapper,"secret prompt")).includes("secret prompt"));
    const marker={id:"x"},submission={scopeKey:"draft-tab:1"},head={id:"rollover-x",kind:"rollover",status:"awaiting-response",submission};
    const owner={},user={closest:()=>owner},assistant={closest:()=>owner};
    const state={queue:[head,{repeatRemaining:"unlimited"}],rolloverDraft:marker,draftMigrationStage:"waiting-accepted-prompt"};
    let accepted="",complete=true,busy=false;
    const ctx={draftSubmissionRouteMatches:()=>true,acceptedSubmissionKey:()=>accepted,rolloverFirstPrompt:()=>user,getLatestAssistantTurn:()=>assistant,
      isConversationViewCurrent:()=>true,getModernTurnEvidence:()=>({complete}),getNativeStopButton:()=>busy,getStreamingIndicator:()=>false,getActiveWorkIndicator:()=>false,
      getActiveDictationControl:()=>false,getTranscriptionIndicator:()=>false,findErrorRetryButton:()=>false};
    const review=new Function(...Object.keys(ctx),extract(content,"  function completedHandoffNeedsScopeReview(","  async function waitForActiveResponseScope(")+";return completedHandoffNeedsScopeReview;")(...Object.values(ctx));
    check("complete first response with missing receipt requires scope review",review(state,"conversation:abcdefgh",submission));
    accepted="user:id:verified";check("valid acceptance proceeds to migration not review",!review(state,"conversation:abcdefgh",submission));accepted="";
    complete=false;check("in-progress response never retired",!review(state,"conversation:abcdefgh",submission));complete=true;
    busy=true;check("real Stop control prevents terminal review",!review(state,"conversation:abcdefgh",submission));busy=false;
    state.scopeSwitching=true;check("in-flight migration not interrupted",!review(state,"conversation:abcdefgh",submission));state.scopeSwitching=false;
    check("foreign marker cannot trigger recovery",!review({...state,rolloverDraft:{id:"other"}},"conversation:abcdefgh",submission));
    const barrier=extract(content,"  async function waitForActiveResponseScope(","  async function waitForResponseFinished(");
    const waitState={activeRunScope:"draft-tab:1",scopeKey:"draft-tab:1",leaseScope:"draft-tab:1"};
    let ticks=0,captured="";
    const bctx={state:waitState,getScopeKeyForLocation:()=>"conversation:abcdefgh",draftSubmissionRouteMatches:()=>true,isDraftScope:()=>true,
      completedHandoffNeedsScopeReview:()=>true,reportQueueWait:()=>{},captureQueueDiagnostic:(a,b)=>{captured=b;},switchQueueScopeIfNeeded:async()=>{},wait:async()=>{ticks++;if(ticks>6)throw Error("unbounded fixture");}};
    const waitForScope=new Function(...Object.keys(bctx),barrier+";return waitForActiveResponseScope;")(...Object.values(bctx));
    check("stable terminal unverified handoff exits wait without consuming or replay",!await waitForScope(submission)&&ticks===2&&waitState.abort&&captured==="scope-acceptance-unverified"&&head.status==="awaiting-response"&&state.queue[1].repeatRemaining==="unlimited");
  }

  {
    const source=extract(content,"  function plainEditorText(","  function clearComposerText(");
    const tn=v=>({nodeType:3,nodeValue:v});
    const p=v=>({nodeType:1,tagName:"P",childNodes:[tn(v)]});
    const original="Tiếp tục: Đối chiếu tiếng Việt.\n\n\`code\` — ✓ 😀";
    const editor={nodeType:1,tagName:"DIV",childNodes:[p("Tiếp tục: Đối chiếu tiếng Việt."),p("\`code\` — ✓ 😀")],innerText:original,textContent:original.replace(/\n/g,""),matches:()=>true,querySelector:()=>null,isConnected:true,focus(){},dispatchEvent(){throw Error("unexpected synthetic event");}};
    const calls=[],ctx={getComposerInput:()=>editor,normalizeText:v=>String(v||"").replace(/\s+/g," ").trim(),tr:(_z,en)=>en,
      window:{getSelection:()=>({removeAllRanges(){},addRange(){}})},document:{createRange:()=>({selectNodeContents(){}}),execCommand:(...args)=>calls.push(args)}};
    const fn=new Function(...Object.keys(ctx),source+";return {setComposerText,composerComparisonMethod};")(...Object.values(ctx));
    check("Unicode and markdown literal passed unchanged in one command", (fn.setComposerText(original),calls.length===1&&calls[0][0]==="insertText"&&calls[0][2]===original));
    check("structured and joined raw paragraph text can agree",fn.composerComparisonMethod(original)==="primary");
    editor.innerText=original+" extra";check("structured primary cannot hide extra rendered characters",!fn.composerComparisonMethod(original));
    editor.innerText=original;editor.textContent=original+" extra";check("structured primary cannot hide extra raw characters",!fn.composerComparisonMethod(original));
    editor.textContent=original;editor.querySelector=()=>({});check("non-text nodes block primary match too",!fn.composerComparisonMethod(original));
    editor.querySelector=()=>null;editor.isConnected=false;
    let blocked=false;try{fn.setComposerText(original);}catch(_){blocked=true;}check("remounted editor never receives a write",blocked&&calls.length===1);
    const preview=new Function("normalizeRepeatRemaining",extract(content,"  function makeRecoveryPreview(","  async function recoverRolloverDraftAfterReload(")+";return makeRecoveryPreview;")(n=>n);
    const target={queue:[{kind:"rollover",text:original,repeatRemaining:1},{text:"tiếp",repeatRemaining:"unlimited"}],newConversationMessage:original,autoStopEnabled:true};
    const view=preview(target,"conversation:abcdefgh",false);
    check("preserved queue preview retains full Unicode and unlimited repeats",view.rows[0].text===original&&view.rows[1].repeatRemaining==="unlimited"&&view.newConversationMessage===original&&view.autoStopEnabled);
    view.rows[1].text="changed";check("display preview cannot mutate durable queue rows",target.queue[1].text==="tiếp");
    check("preserved rows are read-only and not assigned to active queue",content.includes("textarea.readOnly=true;textarea.value=row.text")&&content.includes('setTextIfChanged(count,"Preserved "+state.reloadRecoveryCandidate.count)')&&!content.includes("state.queue=state.reloadRecoveryCandidate.rows"));
  }

  {
    const source=extract(content,"  function autoStopInstruction(","  // Identical handoff-only draft settings");
    const f=new Function("normalizeRepeatRemaining",source+";return {makeRolloverBinding,rolloverBindingMatches,planRollover};")(v=>v);
    const ble={scopeKey:"conversation:ble12345",rolloverId:"a",pausedReason:"error",newConversationMessage:"Tiếp tục BLE P0–P8, improve/new-ble-fllow",autoStopEnabled:false,queue:[{id:"b",text:"tiếp",repeatRemaining:"unlimited",status:"pending"}]};
    const marker={id:"a",scope:ble.scopeKey,binding:f.makeRolloverBinding(ble,ble.scopeKey)};
    const vcu={...ble,scopeKey:"conversation:vcu12345",newConversationMessage:"tiếp tục [VCU](https://example.com) develop"};
    check("transaction freezes source text and unlimited repetitions",f.planRollover(ble,"a","draft-tab:1",marker).target.queue[0].text===ble.newConversationMessage&&f.planRollover(ble,"a","draft-tab:1",marker).target.queue[1].repeatRemaining==="unlimited");
    check("wrong source conversation rejected even if transaction ID same",!f.planRollover(vcu,"a","draft-tab:1",marker));
    check("wrong task text rejected even if scope same",!f.planRollover({...ble,newConversationMessage:vcu.newConversationMessage},"a","draft-tab:1",marker));
    check("Auto Stop changes cannot change a frozen handoff",!f.planRollover({...ble,autoStopEnabled:true},"a","draft-tab:1",marker));
    check("legacy plan remains compatible without binding",!!f.planRollover(ble,"a","draft-tab:1"));
    const recovery=extract(content,"  async function recoverRolloverDraftAfterReload(","  async function checkRolloverRecovery(");
    check("mismatched recovery preserves error pause and exact accepted receipt",recovery.includes('failureCode:exact?"":"handoff-text-mismatch"')&&recovery.includes('pausedReason:exact?')&&recovery.includes('acceptedUserKey:accepted.key'));
    const retry=extract(content,"  async function retryAwaitingResponse(","  // Explicit Retry");
    check("mismatched recovery retry needs a new native matching completed prompt",retry.includes('key===item.submission.acceptedUserKey')&&retry.includes('verifyOriginalPrompt(user,wanted,sameReceipt,manual)')&&retry.includes('!ready()')&&retry.includes('correctionRequired?(originalVerified?"resume":"corrected")'));
    check("editor owner and authoritative storage both verified on save",content.includes("inputOwner.scope!==scope")&&content.includes('String(saved.newConversationMessage||"")!==inputOwner.saved'));
    check("scope is rechecked after asynchronous queue load",content.includes("state.scopeKey!==runScope || getScopeKeyForLocation()!==runScope || state.scopeSwitching"));
    check("handoff cannot execute in another project draft",content.includes("!isVerifiedProjectDraft(location.pathname,state.rolloverDraft.project)"));
  }

  {
    const apiSource=load("export/conversation-api.js");
    const raw=extract(apiSource,"  function originalUserPromptMatches(","  async function verifyOriginalUserPrompt(");
    const branch=extract(apiSource,"  function readActiveBranch(","  function activeMessageEntries(");
    const f=new Function("normalizeText",branch+raw+";return originalUserPromptMatches;")(v=>String(v||"").replace(/\s+/g," ").trim());
    const expected="Tiếp tục BLE [link](https://example.com)\n\n[CHATQUEUE:DONE]";
    const user={author:{role:"user"},content:{content_type:"text",parts:[expected]}};
    const data={current_node:"a",mapping:{u:{parent:null,message:user},a:{parent:"u",message:{author:{role:"assistant"}}}}};
    check("original server text matches despite rendered markdown differences",f(data,expected));
    check("foreign task never verified by length alone",!f(data,"VCU "+expected));
    check("incomplete active branch cannot verify",!f({...data,current_node:"missing"},expected));
    const second={...data,current_node:"b",mapping:{...data.mapping,b:{parent:"a",message:user}}};
    check("first handoff requires exactly one user turn",!f(second,expected)&&f(second,expected,false));
    check("attachment prompt rejected",!f({...data,mapping:{...data.mapping,u:{parent:null,message:{...user,metadata:{attachments:[{}]}}}}},expected));
    const src=extract(content,"  let originalPromptProof=null","  function acceptedPromptTextMatches(");
    let key="user:id:abc:1:ff",count=1,called=0,match=true,scope="conversation:abcdefgh";
    const node={},loc={pathname:"/c/abcdefgh"};
    const ctx={location:loc,getScopeKeyForLocation:()=>scope,getLatestUserTurn:()=>node,getTurnIdentity:()=>key,getConversationTurns:()=>Array.from({length:count},()=>({role:"user"})),getComposerText:()=>"",normalizeText:v=>String(v||"").trim(),isConversationScope:s=>s.startsWith("conversation:"),window:{__CQS_CONVERSATION_API__:{verifyOriginalUserPrompt:async()=>{called++;return match;}}}};
    const proof=new Function(...Object.keys(ctx),src+";return {verifyOriginalPrompt,hasOriginalPromptProof};")(...Object.values(ctx));
    check("server proof is cached for exact current native user and text",await proof.verifyOriginalPrompt(node,expected)&&proof.hasOriginalPromptProof(node,expected)&&called===1);
    check("cached proof cannot authorize another task",!proof.hasOriginalPromptProof(node,"VCU"));
    key="user:id:other:1:ff";check("edited or replaced turn invalidates proof",!proof.hasOriginalPromptProof(node,expected));
    count=2;check("automatic first prompt verification refuses multiple turns",!await proof.verifyOriginalPrompt(node,expected)&&called===1);
    count=1;match=false;check("negative server proof remains blocked",!await proof.verifyOriginalPrompt(node,expected,true,true));
    const retry=extract(content,"  async function retryAwaitingResponse(","  // Explicit Retry");
    check("same accepted original can resume without new message or confirm",retry.includes("if(sameReceipt&&exact) originalVerified=true")&&retry.includes('originalVerified?"resume":"corrected"'));
    check("different completed manual command requires explicit approval before one-shot retirement",retry.includes("if(!manual) return;")&&retry.includes("if(!ready() || sameReceipt)")&&retry.includes("if(!window.confirm(message)||!unchanged()||!ready()) return;")&&retry.includes("consumeCompletedRepeat(state.queue,item.id)"));
    check("automatic mismatch retry never asks user to confirm",content.includes("await retryAwaitingResponse(false);return;"));
  }

  {
    const tabs=extract(content,"  const MANAGER_TABS=","  function ensureManager()");
    const state={managerTab:"rollover"};
    const panels=["queue","rollover","automation","tools"].map(name=>({dataset:{cqsTabPanel:name},hidden:false}));
    const buttons=Object.fromEntries(panels.map(p=>[p.dataset.cqsTabPanel,{setAttribute(k,v){this[k]=v;}}]));
    const manager={querySelectorAll:()=>panels,querySelector:s=>buttons[s.match(/tab-([^']+)/)?.[1]]};
    const f=new Function("state",tabs+";return {normalizeManagerTab,renderManagerTabs};")(state);
    for(const name of Object.keys(buttons)) {
      state.managerTab=name;f.renderManagerTabs(manager);
      check("only "+name+" panel visible and selected",panels.filter(p=>!p.hidden).length===1&&panels.find(p=>!p.hidden).dataset.cqsTabPanel===name&&buttons[name]["aria-selected"]==="true"&&buttons[name].tabIndex===0);
    }
    check("legacy Auto Stop tab maps to Automation",f.normalizeManagerTab("auto-stop")==="automation");
    check("invalid tab falls back to Queue",f.normalizeManagerTab("unknown")==="queue");
    const exportCode=load("export/conversation-export.js");
    const embed=extract(exportCode,"  let embeddedToolsMenu=null;","  function ensureControl()");
    const menu={parentElement:null,hidden:true,dataset:{},listeners:0,addEventListener(){this.listeners++;},removeAttribute(){},querySelectorAll:()=>[]};
    const trigger={removeAttribute(){},setAttribute(){}},label={};
    const control={querySelector:s=>s==="#cqs-export-menu"?menu:s===".cqs-export-trigger"?trigger:label};
    const host={isConnected:true,appendChild(node){node.parentElement=this;}};
    const mount=new Function("ensureControl","handleControlClick",embed+";return {mountTools,setDrawerOpen};")(()=>control,()=>{});
    check("Tools moves existing live menu and does not duplicate listener",mount.mountTools(host)&&mount.mountTools(host)&&menu.parentElement===host&&menu.listeners===1&&!menu.hidden&&label.textContent==="Queue Manager");
    mount.setDrawerOpen(true);check("top launcher hides when drawer is open",control.hidden===true);
    mount.setDrawerOpen(false);check("top launcher remains available for an empty queue",control.hidden===false);
    check("scheduled editor and rows share Automation page",content.includes('querySelector("[data-cqs-schedule-editor]").appendChild(panel)')&&content.includes("scheduledList.appendChild(card)")&&content.includes("state.scheduleEditorScope!==state.scopeKey"));
    check("fixed drawer and reduced motion",load("content.css").includes("width:clamp(420px,43vw,660px)")&&load("content.css").includes("cqs-tab-in")&&load("content.css").includes("prefers-reduced-motion:reduce"));
  {
    const copied=[],notices=[];
    let denied=false;
    const copy=new Function("navigator","showToast",extract(content,"  async function copyRolloverMessage(","  async function onCqsClick(")+";return copyRolloverMessage;")({clipboard:{writeText:async value=>{if(denied)throw Error("denied");copied.push(value);}}},message=>notices.push(message));
    const input={value:"  unsaved\nStart message\n",readOnly:true,disabled:true};
    const manager={querySelector:s=>s==="[data-cqs-rollover-message]"?input:null};
    check("Start Copy preserves exact unsaved multiline text even when read-only",await copy(manager)&&copied[0]===input.value&&notices.at(-1).includes("copied"));
    input.value="";
    check("empty Start message does not replace clipboard",!await copy(manager)&&copied.length===1);
    denied=true;input.value="not copied";
    check("Start Copy reports clipboard rejection honestly",!await copy(manager)&&copied.length===1&&notices.at(-1).includes("did not allow"));
    check("Start Copy action is available before rollover mutation locks",content.includes('data-cqs-action="copy-rollover-message"')&&content.indexOf('if (action==="copy-rollover-message")')<content.indexOf('if ((state.rolloverId || state.rolloverRecovering) && !['));
  }
    check("existing queue action bindings preserved",["continue","stop","clear","add-current","save-rollover-message","toggle-auto-stop","export-diagnostic","copy-auto-stop-instruction","recover-rollover","return-rollover-source"].every(action=>content.includes('data-cqs-action="'+action+'"')));
  }

  {
    const heading=new Function(extract(content,"  function queueItemHeading(","  function renderRepeatControls(")+";return queueItemHeading;")();
    check("one-shot handoff never labeled unlimited",heading({kind:"rollover",status:"awaiting-response",repeatRemaining:"unlimited"})==="Start message · One-shot · awaiting response");
    check("live card status updates without replacing editor",extract(content,"  function renderRepeatControls(","  async function changeItemRepeat(").includes("queueItemHeading(item)"));
    const editable=new Function("state",extract(content,"  function editableQueueMessage(","  function canEditQueueMessage(")+";return editableQueueMessage;")({});
    const row={id:"q",text:"old",status:"pending",repeatRemaining:"unlimited"};
    check("pending queue message is editable, including a later running row",editable(row,{queue:[row],running:false})&&editable(row,{queue:[{},row],running:true}));
    check("active, prepared, submitted, uncertain, and rollover rows are protected",!editable(row,{queue:[row],running:true})&&["prepared","sending","awaiting-response","uncertain"].every(status=>!editable({...row,status},{queue:[],running:false}))&&!editable({...row,kind:"rollover"},{queue:[],running:false})&&!editable({...row,submission:{}},{queue:[],running:false}));
    check("empty current input opens a multiline editor without touching native composer",content.includes('await addCurrentComposerToQueue(true);')&&content.includes('if(promptWhenEmpty) openQueueMessageEditor();')&&content.includes('data-cqs-message-editor-text'));
    check("edits check original text and scope under the lease",content.includes('item.text===draft.original')&&content.includes('const saved=await storageGet(scope);')&&content.includes('item.text=text;'));
    const moveSource=extract(content,"  function editableQueueMessage(","  function canEditQueueMessage(");
    const pending=id=>({id,text:id,status:"pending",repeatRemaining:id==="b"?"unlimited":3});
    const moveState={queue:[pending("a"),pending("b"),pending("c")],running:true};
    const moves=new Function("state","canEditRepeat",moveSource+";return {queueMovePair,canMoveQueueMessage,swapQueueMessage};")(moveState,()=>true);
    check("running queue allows pending neighbors to swap",moves.canMoveQueueMessage("b",1)&&moves.canMoveQueueMessage("c",-1));
    check("active head cannot move or be crossed",!moves.canMoveQueueMessage("a",1)&&!moves.canMoveQueueMessage("b",-1));
    check("pending swap preserves all rows and Unlimited",moves.swapQueueMessage(moveState,"b",1,"c")&&moveState.queue.map(x=>x.id).join(",")==="a,c,b"&&moveState.queue[2].repeatRemaining==="unlimited");
    check("stale neighbor rejected without mutating queue",!moves.swapQueueMessage(moveState,"b",-1,"a")&&moveState.queue.map(x=>x.id).join(",")==="a,c,b");
    moveState.running=false;
    check("stopping enables valid head moves immediately",moves.canMoveQueueMessage("a",1)&&moves.canMoveQueueMessage("c",-1));
    check("queue edges and invalid directions stay disabled",!moves.canMoveQueueMessage("a",-1)&&!moves.canMoveQueueMessage("b",1)&&!moves.canMoveQueueMessage("c",2));
    for(const status of ["prepared","sending","awaiting-response","uncertain"]) {
      moveState.queue[1].status=status;
      check("cannot cross "+status+" row",!moves.canMoveQueueMessage("a",1)&&!moves.canMoveQueueMessage("b",-1)&&!moves.canMoveQueueMessage("c",1));
    }
    moveState.queue[1].status="pending";moveState.queue[1].kind="rollover";
    check("frozen handoff cannot be moved or crossed",!moves.canMoveQueueMessage("a",1)&&!moves.canMoveQueueMessage("b",-1));
    moveState.queue[1].kind="";moveState.rolloverJournal={id:"pending"};
    check("pending rollover journal blocks reorder",!moves.canMoveQueueMessage("a",1));
    check("move controls refresh on every live manager update",extract(content,"  function renderRepeatControls(","  async function changeItemRepeat(").includes("button.disabled=!canMoveQueueMessage(item.id,delta)"));

    const src=extract(content,"  function renderStartEditState(","  function renderRolloverSettings(");
    const input={value:"Tiếp",readOnly:false},out={};
    const render=new Function("rolloverInputState","setTextIfChanged",src+";return renderStartEditState;")({get:()=>({saved:"tiếp"})},(el,v)=>el.textContent=v);
    render({querySelector:s=>s.includes("rollover-message")?input:out});
    check("start message shows unsaved state and character count",out.textContent.startsWith("Unsaved changes · 4"));
    const host={isConnected:true,parentElement:null,dataset:{}},control={querySelector:()=>null,appendChild(x){x.parentElement=this;}},slot={appendChild(x){x.parentElement=this;}},drawer={hidden:true,querySelector:()=>slot},state={host};
    const source=load("export/recent-files.js");
    const getHost=new Function("state","document",extract(source,"  function ensureHost()","  function renderTimer(")+";return ensureHost;")(state,{getElementById:id=>id==="cqs-manager"?drawer:control});
    check("single activity host stays with closed launcher",getHost()===host&&host.parentElement===control);
    drawer.hidden=false;check("same generation timer/file host follows open drawer",getHost()===host&&host.parentElement===slot);
    drawer.hidden=true;check("activity host returns without cloning",getHost()===host&&host.parentElement===control);
    check("stale schedule refresh cannot replace current conversation data",extract(content,"  async function refreshScheduledItems(","  async function openSchedulePanel(").includes("if(scope!==state.scopeKey||scope!==getScopeKeyForLocation())"));
  }

  {
    // A newly opened chat must never adopt another tab's durable state.
    const oldScope="draft-tab:21",otherScope="draft-tab:22",conv="conversation:abcdefgh";
    const key=s=>"cqs_queue_sender_state_v5:"+encodeURIComponent(s),journalKey="cqs_rollover_tab_v1:21",scheduleKey="cqs_scheduled_messages_v1";
    const draft={scopeKey:oldScope,queue:[{text:"old prompt"}]},journal={id:"old",scope:conv};
    const schedule={id:"old-schedule",scopeKey:oldScope},other={scopeKey:otherScope,queue:[{text:"other prompt"}]};
    const conversation={scopeKey:conv,queue:[{text:"running prompt"}]};
    const stored={[key(oldScope)]:draft,[journalKey]:journal,[key(otherScope)]:other,[key(conv)]:conversation,
      [scheduleKey]:{items:[schedule,{id:"other-schedule",scopeKey:otherScope}]}};
    const leases={[oldScope]:{tabId:21},[conv]:{tabId:22}};
    const cleared=[];let unblock;
    const gate=new Promise(resolve=>{unblock=resolve;}),tasks=new Map();
    const env={newTabIsolationTasks:tasks,withQueueLeaseMutation:async fn=>{await gate;return fn();},
      withScheduleMutation:fn=>fn(),queueLeaseStorage:{get:async keys=>Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(k=>[k,stored[k]])),
      set:async v=>Object.assign(stored,v)},readQueueLeaseState:async()=>({leases,changed:false}),writeQueueLeaseState:async()=>{},
      makeToken:()=>"fixture",SCHEDULE_STORAGE_KEY:scheduleKey,api:{alarms:{clear:async id=>cleared.push(id)}},
      scheduleAlarmName:id=>id,senderTabId:s=>s.tab.id};
    const code=extract(bg,"  async function isolateNewTabQueue(","  function claimLegacyQueue(");
    const helpers=new Function(...Object.keys(env),code+";return {beginNewTabIsolation,getQueueTabContext,legacyQueueMatchesConversation};")(...Object.values(env));
    helpers.beginNewTabIsolation(21);
    let replied=false;
    const ready=helpers.getQueueTabContext({tab:{id:21},frameId:0}).then(r=>{replied=true;return r;});
    await Promise.resolve();
    check("new tab handshake waits for isolation",!replied);
    unblock();
    check("new tab handshake resolves only after old state is isolated",(await ready).tabId===21);
    check("new tab gets empty draft and journal; other tab and running conversation unchanged",stored[key(oldScope)]===null&&stored[journalKey]===null&&stored[key(otherScope)]===other&&stored[key(conv)]===conversation);
    check("orphaned draft/journal preserved without automatic replay",stored["cqs_orphaned_tab_queue_v1:21:fixture"].draft===draft&&stored["cqs_orphaned_tab_queue_v1:21:fixture"].journal===journal);
    check("only reused tab's draft schedule and lease isolated",stored[scheduleKey].items.length===1&&stored[scheduleKey].items[0].scopeKey===otherScope&&stored["cqs_orphaned_tab_schedule_v1:21:fixture"].items[0]===schedule&&cleared[0]==="old-schedule"&&!leases[oldScope]&&leases[conv].tabId===22);
    check("normal reload does not archive current draft",(await helpers.getQueueTabContext({tab:{id:22},frameId:0})).tabId===22&&stored[key(otherScope)]===other);
    check("unknown and child frame identities rejected",(await helpers.getQueueTabContext({tab:{id:-1}})).tabId===-1&&(await helpers.getQueueTabContext({tab:{id:21},frameId:2})).tabId===-1);
    const match=helpers.legacyQueueMatchesConversation;
    check("legacy queue requires exact conversation identity",match({conversationId:"abcdefgh"},"abcdefgh")&&match({savedPath:"/c/abcdefgh"},"abcdefgh")&&!match({queue:[]},"abcdefgh")&&!match({conversationId:"ijklmnop"},"abcdefgh")&&!match({scopeKey:"draft-tab:21",conversationId:"abcdefgh"},"abcdefgh")&&!match({conversationId:"abcdefgh",savedPath:"/c/ijklmnop"},"abcdefgh"));
    const src=extract(content,"  function rolloverJournalAppliesToRoute(","  async function readRolloverJournalForScope(");
    const applies=new Function("validRolloverJournal","isDraftScope","isVerifiedProjectDraft",src+";return rolloverJournalAppliesToRoute;")(j=>!!j?.id,s=>s.startsWith("draft-tab:"),(p,project)=>p==="/g/"+project+"/project");
    const tx={id:"tx",scope:conv,sourcePath:"/c/abcdefgh",project:"g-p-test",createdAt:100},destination="/g/g-p-test/project";
    check("manual new chat does not adopt prepared or unrelated journal",!applies(tx,oldScope,destination,true)&&!applies({...tx,sameTabNavigationAt:101},oldScope,destination,false)&&!applies({...tx,sameTabNavigationAt:101},"conversation:ijklmnop","/c/ijklmnop",true));
    check("source and explicitly navigated same-tab destination retain rollover",applies(tx,conv,tx.sourcePath,false)&&applies({...tx,sameTabNavigationAt:101},oldScope,destination,true));
    check("unknown tab handshake never reads queue storage",content.includes("if(!(await initializeTabContext()))")&&!content.includes('draft-tab:unknown'));
  }

  {
    const src=extract(content,"  function interruptedExecutionReceipt(","  // Identical handoff-only draft settings");
    const predicates=extract(content,"  function canRetryRolloverNavigation(","  async function checkRolloverRecovery(");
    const f=new Function("normalizeRepeatRemaining","composeRolloverMessage","rolloverBindingMatches",src+predicates+";return {interruptedExecutionReceipt,rolloverSourceHandoffAllowed,interruptedExecutionSourceVerified,planRollover,canAutoStartLengthRollover,hasUntransferredRolloverWork};")(n=>n??1,v=>v.newConversationMessage,()=>true);
    const validator=new Function(extract(bg,"  function interruptedExecutionReceipt(","  function openRolloverCleanTab(")+";return rolloverSourceHandoffAllowed;")();
    const scope="conversation:abcdefgh",path="/g/g-p-test/c/abcdefgh",target="draft-tab:12";
    const head={id:"rollover-old",kind:"rollover",text:"Start",repeatRemaining:1,status:"uncertain",submission:{scopeKey:"draft-tab:12",path:"/g/g-p-test/project",acceptedUserKey:"user:id:accepted:5:abcd",prepared:false}};
    const tail={id:"q",text:"tiếp",status:"pending",submission:null,repeatRemaining:"unlimited"};
    const value={scopeKey:scope,savedPath:path,pausedReason:"error",failureCode:"conversation-length-limit",newConversationMessage:"Start",queue:[head,tail],rolloverId:"fresh"};
    const proof=f.interruptedExecutionReceipt(value),journal={id:"fresh",scope,sourcePath:path,interruptedExecution:proof};
    const evidence={currentView:true,liveKey:"",nativeLengthAlert:true,busy:false,draft:false,latestAssistant:true};
    check("nc3 accepted migrated initial Start has recovery proof",proof?.initialHandoff===true&&validator(value,journal)&&f.rolloverSourceHandoffAllowed(value,journal));
    check("nc3 terminal alert permits retry despite formatted DOM mismatch",f.interruptedExecutionSourceVerified(value,proof,scope,path,evidence));
    check("nc3 missing native alert or busy/draft/foreign view remains blocked",[{nativeLengthAlert:false},{busy:true},{draft:true},{currentView:false}].every(c=>!f.interruptedExecutionSourceVerified(value,proof,scope,path,{...evidence,...c})));
    check("nc3 invalid or foreign receipt cannot authorize recovery",!f.interruptedExecutionReceipt({...value,queue:[{...head,submission:{...head.submission,path:"/g/g-p-other/project"}},tail]})&&!f.interruptedExecutionReceipt({...value,queue:[{...head,submission:{...head.submission,acceptedUserKey:""}},tail]}));
    check("nc3 paused initial Start becomes eligible for automatic recovery",f.canAutoStartLengthRollover({...value,rolloverId:""},{node:{}},10000));
    const plan=f.planRollover(value,journal.id,target,journal);
    check("nc3 preserves old receipt and sends only fresh Start plus Unlimited tail",plan?.source.queue.length===1&&plan.source.queue[0].submission===head.submission&&plan.target.queue.length===2&&plan.target.queue[0].id==="rollover-fresh"&&plan.target.queue[1].repeatRemaining==="unlimited");
    check("nc3 cannot repeat old archived handoff",!f.hasUntransferredRolloverWork(plan.source));
  }
  {
    const scope="conversation:abcdefgh",path="/c/abcdefgh",draftScope="draft-tab:12",other="draft-tab:13";
    const key=s=>"cqs_queue_sender_state_v5:"+encodeURIComponent(s),jkey="cqs_rollover_tab_v1:12",skey="schedules";
    const source={scopeKey:scope,rolloverId:"tx",pausedReason:"error",standaloneRolloverConfirmed:true,newConversationMessage:"Start",queue:[{id:"q",repeatRemaining:"unlimited"}]};
    const journal={id:"tx",scope,sourcePath:path,project:"standalone",navigationIntent:true,standaloneConfirmed:true};
    const draft={scopeKey:draftScope,queue:[{id:"old",text:"preserve"}]},otherDraft={scopeKey:other,queue:[{id:"other"}]};
    const oldSchedule={id:"old-s",scopeKey:draftScope,status:"scheduled"},otherSchedule={id:"other-s",scopeKey:other,status:"scheduled"};
    const stored={[key(scope)]:source,[key(draftScope)]:draft,[key(other)]:otherDraft,[jkey]:journal,[skey]:{items:[oldSchedule,otherSchedule]}};
    let leases={},writes=0;const cleared=[];
    const env={withQueueLeaseMutation:fn=>fn(),withScheduleMutation:fn=>fn(),senderTabId:s=>s.tab.id,trustedChatOrigin:u=>u.startsWith("https://chatgpt.com/")?"https://chatgpt.com":"",
      URL:class{constructor(url){this.pathname=url.slice("https://chatgpt.com".length);}},queueLeaseStorage:{get:async keys=>Object.fromEntries(keys.map(k=>[k,stored[k]])),set:async v=>{writes++;Object.assign(stored,v);}},
      SCHEDULE_STORAGE_KEY:skey,readQueueLeaseState:async()=>({leases}),rolloverSourceHandoffAllowed:()=>true,makeToken:()=>"fixture",api:{alarms:{clear:async id=>cleared.push(id)}},scheduleAlarmName:id=>id};
    const archive=new Function(...Object.keys(env),extract(bg,"  function archiveOccupiedRolloverDraft(","  function queueLeaseReply(")+";return archiveOccupiedRolloverDraft;")(...Object.values(env));
    const sender={tab:{id:12,url:"https://chatgpt.com"+path},url:"https://chatgpt.com"+path,frameId:0};
    check("nc2 wrong journal cannot archive draft",!(await archive({id:"foreign"},sender)).ok&&writes===0);
    leases[draftScope]={tabId:12};check("nc2 active draft lease is protected",!(await archive({id:"tx"},sender)).ok&&writes===0);leases={};
    stored[skey].items=[{...oldSchedule,status:"firing"},otherSchedule];check("nc2 active scheduled send is protected",!(await archive({id:"tx"},sender)).ok&&writes===0);
    stored[skey].items=[oldSchedule,otherSchedule];
    check("nc2 occupied draft safely archived for same-tab rollover",(await archive({id:"tx"},sender)).ok&&stored[key(draftScope)]===null&&writes===1);
    check("nc2 source journal Unlimited queue and other tab unchanged",stored[key(scope)]===source&&source.queue[0].repeatRemaining==="unlimited"&&stored[jkey]===journal&&stored[key(other)]===otherDraft);
    check("nc2 archived draft and schedule preserved without automatic execution",stored["cqs_orphaned_tab_queue_v1:12:fixture"].draft===draft&&stored["cqs_orphaned_tab_queue_v1:12:fixture"].scheduledItems[0]===oldSchedule&&stored[skey].items[0]===otherSchedule&&cleared[0]==="old-s");
    check("nc2 archiving is idempotent",(await archive({id:"tx"},sender)).ok&&writes===1);
  }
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
