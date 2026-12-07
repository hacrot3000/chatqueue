(() => {
  const api=globalThis.chrome;
  const urls=new Map();
  const workerUrl=api.runtime.getURL("background-worker.js");
  function allowedSender(sender) {
    return sender?.id===api.runtime.id && !sender.tab && (sender.url===workerUrl || (!sender.url && (!sender.origin || sender.origin===workerUrl.slice(0,workerUrl.lastIndexOf("/")))));
  }
  function release(url) {
    const record=urls.get(url);
    if(!record) return;
    clearTimeout(record.timer);urls.delete(url);URL.revokeObjectURL(url);
  }
  async function prepare(message) {
    const url=new URL(message.url);
    if(!["https://chatgpt.com","https://chat.openai.com"].includes(url.origin)||url.username||url.password) throw new Error("Invalid authenticated origin");
    const allowed=new Set(["accept","oai-device-id","oai-language","authorization","chatgpt-account-id"]);
    const headers={};
    for(const [key,value] of Object.entries(message.headers||{})) {
      if(!allowed.has(key.toLowerCase())||typeof value!=="string") throw new Error("Invalid download header");
      headers[key]=value;
    }
    const response=await fetch(url.href,{method:"GET",credentials:"include",redirect:"error",referrerPolicy:"no-referrer",cache:"no-store",headers});
    if(!response.ok||(/text\/html/i.test(response.headers.get("content-type")||"")&&!/\.html?$/i.test(message.filename))) throw new Error("Authenticated download did not return a file");
    const blobUrl=URL.createObjectURL(await response.blob());
    // Revoke orphaned URLs if the worker dies before starting a download.
    urls.set(blobUrl,{timer:setTimeout(()=>release(blobUrl),300000)});
    return {ok:true,url:blobUrl};
  }
  api.runtime.onMessage.addListener((message,sender,sendResponse)=>{
    if(!["CQS_OFFSCREEN_FETCH","CQS_OFFSCREEN_RELEASE","CQS_OFFSCREEN_BOUND"].includes(message?.type)||!allowedSender(sender)) return undefined;
    if(message.type==="CQS_OFFSCREEN_RELEASE"){release(message.url);sendResponse({ok:true});return false;}
    if(message.type==="CQS_OFFSCREEN_BOUND"){const record=urls.get(message.url);if(record)clearTimeout(record.timer);sendResponse({ok:Boolean(record)});return false;}
    prepare(message).then(sendResponse,()=>sendResponse({ok:false,reason:"download-prepare-failed"}));
    return true;
  });
})();
