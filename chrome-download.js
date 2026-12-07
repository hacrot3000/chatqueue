// Chrome MV3 has no URL.createObjectURL in its service worker.
// Only a verified authenticated download reaches this private offscreen bridge.
(() => {
  const api=globalThis.chrome;
  const doc="offscreen.html", docUrl=api.runtime.getURL(doc);
  const blobPrefix="blob:"+api.runtime.getURL("");
  let creating=null;
  const hasDocument=async()=>Boolean((await api.runtime.getContexts({contextTypes:["OFFSCREEN_DOCUMENT"],documentUrls:[docUrl]})).length);
  async function ensureDocument() {
    if(!creating) creating=(async()=>{
      if(!await hasDocument()) await api.offscreen.createDocument({url:doc,reasons:["BLOBS"],justification:"Create local Blob URLs for authenticated user-requested downloads without forwarding credentials through redirects."});
    })().finally(()=>{creating=null;});
    await creating;
  }
  async function release(url) {
    if(typeof url!=="string"||!url.startsWith(blobPrefix)) return;
    try { if(await hasDocument()) await api.runtime.sendMessage({type:"CQS_OFFSCREEN_RELEASE",url}); } catch (_) {}
  }
  async function start(resolved,filename,options) {
    await ensureDocument();
    let url="";
    try {
      const result=await api.runtime.sendMessage({type:"CQS_OFFSCREEN_FETCH",url:resolved.url,headers:resolved.headers,filename});
      if(!result?.ok || typeof result.url!=="string" || !result.url.startsWith(blobPrefix)) throw new Error("Authenticated download could not be prepared");
      url=result.url;
      const downloadOptions={...options,url};delete downloadOptions.headers;delete downloadOptions.incognito;
      const id=await api.downloads.download(downloadOptions);
      await api.runtime.sendMessage({type:"CQS_OFFSCREEN_BOUND",url}).catch(()=>undefined);
      const items=await api.downloads.search({id}).catch(()=>[]);
      if(["complete","interrupted"].includes(items[0]?.state)) await release(url);
      return id;
    } catch(error) {await release(url);throw error;}
  }
  // Register at worker startup so a restart can release completed URLs.
  api.downloads.onChanged.addListener(change=>{
    if(!["complete","interrupted"].includes(change.state?.current)) return;
    void api.downloads.search({id:change.id}).then(items=>release(items[0]?.url)).catch(()=>undefined);
  });
  globalThis.CQS_CHROME_DOWNLOAD=Object.freeze({start});
})();
