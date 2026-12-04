async function pageTask(a) {
  const rt = (globalThis.browser ?? globalThis.chrome).runtime;
  const R = (status, detail) => ({ status, detail });
  const ask = msg => new Promise(res => { try { rt.sendMessage(msg).then(res, () => res(null)); } catch { res(null); } });
  // Timers via the background page: avoids long-hidden-tab timer throttling chains.
  const pause = async ms => { for(let left=Math.max(0,Number(ms)||0);left>0;){const chunk=Math.min(5000,left);const r=await ask({type:'cq-sleep',ms:chunk});if(!r)await new Promise(x=>setTimeout(x,chunk));left-=chunk;} };
  const norm = p => (p.replace(/\/+$/, '') || '/');
  const squash = s => String(s || '').replace(/\s+/g, ' ').trim();
  const isTest = a.kind === 'test';

  // ---- usage-limit text understanding (also unit-tested in node via a.selftest) ----
  const LIM = /(reached|hit|exceeded|used up|run out of)[^.\n]{0,60}\blimit|\blimit\b[^.\n]{0,40}(reached|hit|exceeded)|too many (requests|messages)|usage cap|you'?re out of (messages|free)|به سقف (?:مصرف|پیام).{0,20}رسید/i;
  const WD = /\b(mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i;
  const MD = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})\b/i;
  const TM = /(\d{1,2}):(\d{2})\s*([ap])\.?m\.?|(\d{1,2}):(\d{2})\b|\b(\d{1,2})\s*([ap])\.?m\b\.?/i;
  const REL = /\b(?:in|after)\s+(?:about\s+|approximately\s+|around\s+|roughly\s+)?(\d+)\s*(days?|hours?|hrs?|h|minutes?|mins?)\b(?:\s*(?:and|,)?\s*(\d+)\s*(days?|hours?|hrs?|h|minutes?|mins?)\b)?/i;
  const parseReset = (text, nowMs) => {
    const t = String(text || '').replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/دو روز دیگر/g,'in 2 days').replace(/پنج ساعت دیگر/g,'in 5 hours').replace(/(\d+)\s*ساعت دیگر/g,'in $1 hours').replace(/(\d+)\s*روز دیگر/g,'in $1 days').replace(/\b(one|two|three|four|five|six|seven|eight)\b/gi,d=>({one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8})[d.toLowerCase()]).replace(/[  ]/g, ' ');
    const iso=t.match(/\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?(?:Z|[+-]\d\d:\d\d)/);if(iso){const ms=Date.parse(iso[0]);return ms>nowMs&&ms-nowMs<=8*86400e3?ms:0;}
    const rel = REL.exec(t);
    if (rel) {
      const un = u => /^d/i.test(u)?86400e3:/^h/i.test(u)?3600e3:60e3;
      const ms = (+rel[1]) * un(rel[2]) + (rel[3] ? (+rel[3]) * un(rel[4]) : 0);
      if (ms > 0 && ms<=8*86400e3) return nowMs + ms;return 0;
    }
    const trig = /(resets?|try again|again (?:at|after|in)|until|come back|available)/i.exec(t);
    const seg = trig ? t.slice(trig.index) : t;
    const tm = TM.exec(seg);
    if (!tm) return 0;
    let hh, mm;
    if (tm[1] !== undefined) { hh = +tm[1]; mm = +tm[2]; const pm = /p/i.test(tm[3]); hh = (hh % 12) + (pm ? 12 : 0); }
    else if (tm[4] !== undefined) { hh = +tm[4]; mm = +tm[5]; }
    else { hh = +tm[6]; mm = 0; const pm = /p/i.test(tm[7]); hh = (hh % 12) + (pm ? 12 : 0); }
    if (hh > 23 || mm > 59) return 0;
    if((tm[1]!==undefined&&(Number(tm[1])<1||Number(tm[1])>12))||(tm[6]!==undefined&&(Number(tm[6])<1||Number(tm[6])>12)))return 0;
    if(/\b(?:PST|PDT|EST|EDT|CST|CDT|MST|MDT|AEST|AEDT|CET|CEST|IST)\b/i.test(seg))return 0;
    const zone=/\b(?:UTC|GMT)(?:\s*([+-])(\d{1,2})(?::?(\d{2}))?)?\b/i.exec(seg);
    const offset=zone&&zone[1]?(zone[1]==='-'?-1:1)*(Number(zone[2])*60+Number(zone[3]||0))*60000:0;
    if(zone&&(Number(zone[2]||0)>14||Number(zone[3]||0)>59))return 0;
    const now = new Date(nowMs+offset), d = new Date(nowMs+offset);
    const get=(date,key)=>date[(zone?'getUTC':'get')+key]();
    const set=(key,...args)=>d[(zone?'setUTC':'set')+key](...args);
    const instant=()=>d.getTime()-offset;
    set('Hours',hh,mm,0,0);
    const md = MD.exec(seg), wd = WD.exec(seg);
    if (md) {
      const mons = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
      const month=mons.indexOf(md[1].slice(0,3).toLowerCase());set('Month',month,+md[2]);if(get(d,'Month')!==month||get(d,'Date')!==+md[2])return 0;
      if(instant()<=nowMs)set('FullYear',get(d,'FullYear')+1);
    } else if (wd) {
      const days = ['sun','mon','tue','wed','thu','fri','sat'];
      const want = days.indexOf(wd[1].slice(0, 3).toLowerCase());
      let add = (want - get(now,'Day') + 7) % 7;
      set('Date',get(d,'Date')+add);
      if (instant() <= nowMs) set('Date',get(d,'Date')+7);
    } else if (/tomorrow/i.test(seg)) {
      set('Date',get(d,'Date')+1);
    } else if (instant() <= nowMs) {
      set('Date',get(d,'Date')+1);
    }
    const ms = instant();
    return ms > nowMs && ms - nowMs < 8 * 86400e3 ? ms : 0;
  };
  const evidence=(text,now)=>{const until=parseReset(text,now);const relative=/\b(in|after)\s+(?:(?:about|approximately|around|roughly)\s+)?(?:\d+|one|two|three|four|five|six|seven|eight)\s*(?:days?|hours?|hrs?|minutes?|mins?)\b/i.test(String(text).replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))||/دیگر/.test(text);const explicitZoneDay=/\b(?:UTC|GMT)(?:\s*[+-]\d{1,2}(?::?\d{2})?)?\b/i.test(text)&&(/tomorrow|today/i.test(text)||MD.test(text)||WD.test(text));const exactISO=explicitZoneDay||/T\d\d:\d\d(?::\d\d)?(?:Z|[+-]\d\d:\d\d)/.test(text);return {text:String(text).slice(0,220),until,confidence:!until?'unknown':/about|approximately|around|roughly|حدود/i.test(text)||(!relative&&!exactISO)?'medium':'high',source:'visible_site_message',reason:until&&!relative&&!exactISO?'The site did not specify a time zone. Check the suggested local time.':!until?'No reliable reset time found. Choose a time manually.':''};};
  if (a.selftest) return R('selftest', JSON.stringify({ limit: LIM.test(a.selftest.text), ...evidence(a.selftest.text, a.selftest.nowMs) }));
  // Scan only visible, service-owned notices. Quoted user/assistant text is not a notice.
  const isVisible=el=>{if(!el?.isConnected)return false;const c=getComputedStyle(el),r=el.getBoundingClientRect();return c.display!=='none'&&c.visibility!=='hidden'&&r.width>4&&r.height>4;};
  const limitInfo = () => {
    if(a.service && !['ChatGPT','Claude'].includes(a.service))return null;
    const sels=['[role="alert"]','[role="status"]','[data-testid*="limit" i]','[data-testid*="rate-limit" i]','form [data-testid*="notice" i]','fieldset [data-testid*="notice" i]'];
    const notices=[...new Set(sels.flatMap(sel=>[...document.querySelectorAll(sel)]))];
    for(const node of notices.reverse()){
      if(!isVisible(node)||node.closest('[data-message-author-role],article,[data-testid="user-message"],[data-testid="assistant-message"],.font-claude-response,[contenteditable],textarea'))continue;
      const text=String(node.innerText||node.textContent||'').replace(/\s+/g,' ').trim();
      if(text.length<8||text.length>400||!LIM.test(text))continue;
      return evidence(text,Date.now());
    }return null;
  };
  // Read-only look for a usage-limit message (used by the watcher below; never types or clicks anything).
  if (a.scan) return R('scan', JSON.stringify(limitInfo()));
  const limited = (lim, typedNote) => {
    const when = lim.until ? ' until ' + new Date(lim.until).toLocaleString('en-US', { hour: '2-digit', minute: '2-digit', weekday: 'short' }) : '';
    return { status: 'limited', until_ms: lim.until || 0, confidence:lim.confidence,
      detail: 'The site reports a usage limit' + when + ': «' + lim.text.slice(0, 120) + '»' + (typedNote || '') };
  };
  const clearBox = b => {
    try {
      if (!b) return;
      if (!b.isContentEditable && 'value' in b) {
        const proto = b.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(b, ''); b.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        b.focus(); const r = document.createRange(), s = getSelection(); r.selectNodeContents(b); s.removeAllRanges(); s.addRange(r); document.execCommand('delete');
      }
    } catch { /* leave as is */ }
  };

  const want = new URL(a.url), here = new URL(location.href);
  if (here.origin !== want.origin || norm(here.pathname) !== norm(want.pathname)) {
    return R(isTest ? 'test_failed' : 'blocked', 'The page navigated elsewhere (possibly a login or deleted chat): \u2066' + here.pathname + '\u2069. Nothing was typed.');
  }
  const S = {
    ChatGPT: { box: ['#prompt-textarea', 'div[contenteditable="true"].ProseMirror', 'textarea[name="prompt-textarea"]', '[data-testid="composer-input"]'],
      send: ['#composer-submit-button', 'button[data-testid="send-button"]', 'button[aria-label="Send prompt"]', 'button[aria-label*="Send"]'],
      stop: ['button[data-testid="stop-button"]', 'button[aria-label*="Stop"]'], user: '[data-message-author-role="user"]' },
    Claude: { box: ['div[contenteditable="true"].ProseMirror', '[data-testid="chat-input"]', 'fieldset [contenteditable="true"]', 'div[contenteditable="true"][role="textbox"]'],
      send: ['button[aria-label="Send message"]', 'button[aria-label*="Send"]', 'fieldset button[type="submit"]'],
      stop: ['button[aria-label="Stop response"]', 'button[aria-label*="Stop"]'], user: '[data-testid="user-message"]' },
    Gemini: { box: ['rich-textarea .ql-editor[contenteditable="true"]', '.ql-editor[contenteditable="true"]', 'div[contenteditable="true"][role="textbox"]'],
      send: ['button.send-button', 'button[aria-label*="Send"]', 'button[mattooltip*="Send"]'], stop: ['button[aria-label*="Stop"]'], user: 'user-query, .user-query' },
    DeepSeek: { box: ['textarea#chat-input', 'textarea'], send: ['button[type="submit"]', 'button[aria-label*="Send" i]'], stop: [], user: '' }
  };
  const generic = { box: ['main textarea', 'textarea', 'main [contenteditable="true"]', '[contenteditable="true"][role="textbox"]', '[contenteditable="true"]'],
    send: ['button[aria-label*="Send" i]', 'button[aria-label*="Submit" i]', 'button[aria-label*="ارسال"]', 'button[type="submit"]'], stop: ['button[aria-label*="Stop" i]'], user: '' };
  const cfg = S[a.service] || generic;

  const visible = el => { if (!el?.isConnected) return false; const c = getComputedStyle(el), r = el.getBoundingClientRect(); return c.display !== 'none' && c.visibility !== 'hidden' && r.width > 4 && r.height > 4; };
  const textOf = el => ('value' in el && typeof el.value === 'string') ? el.value : (el.innerText || el.textContent || '');
  const findBox = () => {
    for (const sel of cfg.box) {
      const els = [...document.querySelectorAll(sel)].filter(e => visible(e) && !e.closest('[role="dialog"],nav,aside') && !/search|جستجو/i.test((e.getAttribute('aria-label') || '') + (e.getAttribute('placeholder') || '')) && !e.readOnly && !e.disabled && ('value' in e || e.isContentEditable));
      if (els.length) return els.sort((x, y) => y.getBoundingClientRect().bottom - x.getBoundingClientRect().bottom)[0];
    }
    return null;
  };
  const findIn = (sels, near) => {
    for (const sel of sels) {
      const els = [...document.querySelectorAll(sel)].filter(e => visible(e) && !e.disabled && e.getAttribute('aria-disabled') !== 'true');
      if (els.length) {
        if (!near) return els[0];
        const form = near.closest('form,fieldset');
        return els.find(e => form && form.contains(e)) || els[0];
      }
    }
    return null;
  };
  const anyVisible = sels => sels.some(s => [...document.querySelectorAll(s)].some(visible));
  const users = () => cfg.user ? [...document.querySelectorAll(cfg.user)] : [];
  const accountMarker=()=>{for(const sel of ['[data-testid="account-email"]','[data-account-email]','[data-testid="accounts-profile-button"]']){const n=document.querySelector(sel);if(!n||!isVisible(n))continue;const raw=n.getAttribute('data-account-email')||n.getAttribute('aria-label')||n.textContent||'';const email=raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);if(email)return email[0].toLowerCase();}return '';};
  const loginOrError=()=>[...document.querySelectorAll('[data-testid="login-button"],[data-testid="signup-button"],[role="alert"]')].some(n=>isVisible(n)&&/log in|sign in|not found|does not exist|no access|unable to load|not available|وارد|دسترسی|یافت نشد/i.test(n.innerText||n.textContent||''));
  const modelOf=()=>{
    const selectors=a.service==='ChatGPT'?['[data-testid="model-switcher-dropdown-button"]','button[aria-label^="Model selector"]','[data-testid="model-selector"]']:a.service==='Claude'?['[data-testid="model-selector-dropdown"]','button[aria-label^="Model selector"]','[data-testid="model-selector"]']:['[data-testid="model-selector"]'];
    for(const sel of selectors){const n=document.querySelector(sel);if(n&&visible(n)){const value=squash(n.innerText||n.textContent||n.getAttribute('aria-label'));if(value&&value.length<100){let mode='';for(const ms of ['[data-testid="reasoning-effort-selector"]','[data-testid="mode-selector"]','button[aria-label^="Reasoning"]']){const m=document.querySelector(ms);if(m&&visible(m)){mode=squash(m.innerText||m.textContent||m.getAttribute('aria-label'));break}}return value+(mode?' · '+mode:'');}}}
    return '';
  };
  const replyProblem=()=>{
    if(globalThis.__chatqueue65_document?.replyStopped)return {reason:'reply_stopped',detail:'A reply was manually stopped. Check and confirm the destination again.'};
    const explicit=[...document.querySelectorAll('[role="alert"],[data-testid="response-error"],[data-testid="response-stopped"]')].filter(n=>visible(n)&&!n.closest('[data-message-author-role="user"]'));
    for(const n of explicit){const t=squash(n.innerText||n.textContent);if(/something went wrong|network error|error generating|failed to generate|response interrupted|خطا در تولید|خطای شبکه/i.test(t))return {reason:'reply_error',detail:'The site reports a reply error. The chain stopped without typing.'};if(/response stopped|stopped generating|پاسخ متوقف/i.test(t)||n.getAttribute('data-testid')==='response-stopped')return {reason:'reply_stopped',detail:'The previous reply stopped. Confirm before continuing the chain.'};}
    return null;
  };
  const documentKey='__chatqueue65_document';
  if(a.inspect){
    if(a.bind_session&&(loginOrError()||!findBox()))return R('blocked','The chat page and composer are not ready. Sign in to the intended account.');
    if(a.bind_session){
      globalThis[documentKey]?.observer?.disconnect();
      if(globalThis[documentKey]?.stopListener)document.removeEventListener('click',globalThis[documentKey].stopListener,true);
      const doc={token:crypto.randomUUID(),marker:accountMarker(),box:findBox(),invalid:false};
      doc.stopListener=e=>{if(cfg.stop.some(sel=>e.target?.closest?.(sel)))doc.replyStopped=true;};
      document.addEventListener('click',doc.stopListener,true);
      doc.observer=new MutationObserver(()=>{if(loginOrError()||!doc.box.isConnected||(doc.marker&&accountMarker()!==doc.marker))doc.invalid=true;});
      doc.observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['aria-label','data-account-email']});globalThis[documentKey]=doc;
    }
    const doc=globalThis[documentKey];
    return R('context',JSON.stringify({document_token:doc&&!doc.invalid?doc.token:'',account_marker:accountMarker(),limit:limitInfo(),model:modelOf(),composer:!!findBox(),send_control:cfg.send.some(sel=>[...document.querySelectorAll(sel)].some(visible)),session_error:loginOrError(),...(a.includeDraft?{draft:textOf(findBox())}:{}),ready:true}));
  }
  const guard=()=>{
    const doc=globalThis[documentKey],target=a.target;
    if(!target||!doc||doc.invalid||doc.token!==target.document_token)return 'The tab reloaded or its session changed. Confirm this account and conversation again.';
    const current=new URL(location.href);if(current.origin!==want.origin||norm(current.pathname)!==norm(want.pathname)||current.search!==want.search)return 'The destination conversation changed.';
    if(loginOrError())return 'A login or access error appeared. Nothing was sent.';
    if(target.model_lock&&(!modelOf()||modelOf()!==target.model))return 'The selected model changed or cannot be read. Check it before sending.';
    const marker=accountMarker();if(target.account_marker&&marker!==target.account_marker)return 'The visible account changed or cannot be verified.';
    return '';
  };
  const initialGuard=guard();if(initialGuard)return {...R(isTest?'test_failed':'blocked',initialGuard),reason:initialGuard.includes('model')?'model_changed':'target_stale'};
  if(cfg===generic&&!isTest)return R('blocked','Automatic sending has no verified adapter for this service; only the dry run is available.');


  let box = null;
  for (let i = 0; i < 90 && !box; i++) { box = findBox(); if (!box) await pause(500); }
  if (!box && !isTest) { const lim = limitInfo(); if (lim) return limited(lim, ' Nothing was typed.'); }
  if (!box) return R(isTest ? 'test_failed' : 'blocked', 'Message composer not found (you may be signed out or the site may have changed). Nothing was typed.');
  if (squash(textOf(box))) return R(isTest ? 'test_failed' : 'blocked', 'The composer has a draft. Nothing was typed to protect it. Clear the draft first.');
  const problem=replyProblem();if(problem)return {status:isTest?'test_failed':'blocked',...problem};
  const visibleLimit=limitInfo();if(visibleLimit)return isTest?R('test_failed','The site still shows a usage limit. Nothing was typed.'):limited(visibleLimit,' Nothing was typed.');
  if (isTest) return R('test_passed', 'The confirmed tab, conversation and composer passed inspection. No text or attachment was sent.');

  // ---- "after the model finishes": wait until the answer is complete, then a gap ----
  if (a.afterReply) {
    let lastMut = Date.now();
    const mo = new MutationObserver(() => { lastMut = Date.now(); });
    mo.observe(document.body, { subtree: true, childList: true, characterData: true });
    const busy = () => cfg.stop.length ? anyVisible(cfg.stop) : (Date.now() - lastMut < 4000);
    const t0 = Date.now(), cap = t0 + Math.max(60_000, a.maxWaitMs || 7_200_000);
    let idleSince = 0;
    for (;;) {
      const failure=replyProblem();if(failure){mo.disconnect();return {status:'blocked',...failure};}
      const guardFailure=guard();if(guardFailure){mo.disconnect();return {status:'blocked',reason:guardFailure.includes('model')?'model_changed':'target_stale',detail:guardFailure};}
      if (busy()) idleSince = 0; else if (!idleSince) idleSince = Date.now();
      if (idleSince && Date.now() - idleSince >= 3000 && Date.now() - t0 >= 4000) break;
      if (Date.now() > cap) { mo.disconnect(); return R('blocked', 'The reply did not finish within ' + Math.round((a.maxWaitMs || 7_200_000) / 60000) + ' minutes. Nothing was typed.'); }
      if (!findBox() && !box.isConnected) { mo.disconnect(); return R('blocked', 'The composer disappeared while waiting for the reply. Nothing was typed.'); }
      await pause(500);
    }
    mo.disconnect();
    if (a.gapSec > 0) await pause(a.gapSec * 1000);
    a.sendAt = Date.now() + 2600;
    box = findBox() || box;
    if (squash(textOf(box))) return R('blocked', 'The composer has a draft. Nothing was typed to protect it. Clear the draft first.');
  }

  // ---- attachments: pulled from the ChatQueue app in slices, then attached like a user would ----
  const files = isTest ? [] : (a.files || []);
  const totalMB = files.reduce((n, f) => n + (f.size || 0), 0) / 1048576;
  const attachLead = files.length ? Math.min(150_000, 35_000 + 3000 * totalMB) : 0;
  const b64 = str => { const bin = atob(str); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  const loadFile = async f => {
    const parts = []; let off = 0;
    while (off < f.size) {
      const r = await ask({ type: 'cq-file', id: a.id, token: a.token, file: f.id, offset: off, length: Math.min(700 * 1024, f.size - off) });
      if (!r || !r.ok || !r.data) throw new Error((r && r.error) || 'Could not read the file from ChatQueue');
      const u = b64(r.data);
      if (!u.length) throw new Error('Received an empty file chunk');
      parts.push(u); off += u.length;
    }
    return new File(parts, f.name, { type: f.mime || 'application/octet-stream', lastModified: Date.now() });
  };
  const occurrences = t => { let n = 0, i = -1; const s = document.body?.innerText || ''; while (t && (i = s.indexOf(t, i + 1)) >= 0) n++; return n; };
  const attachSnap = f => ({
    imgs: document.querySelectorAll('img[src^="blob:"]').length,
    nodes: document.querySelectorAll('[data-testid*="attachment" i],[data-testid*="file-thumbnail" i],[data-testid*="uploaded" i]').length,
    name: occurrences(f.name.length > 24 ? f.name.slice(0, 12) : f.name)
  });
  const attachChanged = (b, n) => n.imgs > b.imgs || n.nodes > b.nodes || n.name > b.name;
  const accepts = (inp, f) => {
    const acc = String(inp.accept || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
    if (!acc.length) return true;
    const ext = '.' + (f.name.split('.').pop() || '').toLowerCase(), mt = (f.type || '').toLowerCase();
    return acc.some(x => x === ext || x === mt || (x.endsWith('/*') && mt.startsWith(x.slice(0, -1))));
  };
  const methods = [
    ['paste', async file => {
      const dt = new DataTransfer(); dt.items.add(file);
      const b = findBox() || box; b.focus();
      b.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }],
    ['input', async file => {
      const dt = new DataTransfer(); dt.items.add(file);
      const inputs = [...document.querySelectorAll('input[type="file"]')].filter(i => !i.disabled);
      const inp = inputs.find(i => accepts(i, file)) || null;
      if (!inp) throw new Error('no file input');
      inp.files = dt.files;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    }],
    ['drop', async file => {
      const dt = new DataTransfer(); dt.items.add(file);
      const target = (findBox() || box).closest('form,fieldset') || findBox() || box;
      for (const t of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true }));
    }]
  ];
  const upScope = () => (findBox() || box)?.closest('form,fieldset') || document.body;
  const uploading = () => [...upScope().querySelectorAll('[role="progressbar"],[aria-busy="true"],[class*="animate-spin"],[class*="spinner" i],[class*="uploading" i],[data-state="uploading"]')].some(visible);
  const attachAll = async () => {
    for (const f of files) {
      let file;
      try { file = await loadFile(f); } catch (e) { return R('blocked', 'The file "' + f.name + '" could not be read (' + e.message + '). Nothing was sent.'); }
      let ok = false;
      for (const [, fn] of methods) {
        const before = attachSnap(f);
        try { await fn(file); } catch { continue; }
        for (let i = 0; i < 24 && !ok; i++) { await pause(300); ok = attachChanged(before, attachSnap(f)); }
        if (ok) break;
      }
      if (!ok) return R('blocked', 'The site rejected file "' + f.name + '" or did not show it as an attachment (unsupported size/type or site change). Nothing was sent. Remove any leftover files manually.');
      await pause(400);
    }
    return null;
  };

  // ---- wait until ~2.5 s before the send time; text is typed then, Send is pressed exactly on time ----
  const waitUntil = async at => {
    let remain = at - Date.now();
    while (remain > 1500) { await pause(Math.min(5000, remain - 1000)); remain = at - Date.now(); }
    if (remain > 0) await new Promise(x => setTimeout(x, remain));
  };
  await waitUntil(a.sendAt - 2500 - attachLead); 

  const beforeGuard=guard();if(beforeGuard)return {status:'blocked',reason:beforeGuard.includes('model')?'model_changed':'target_stale',detail:beforeGuard};
  const beforeProblem=replyProblem();if(beforeProblem)return {status:'blocked',...beforeProblem};
  const currentLimit=limitInfo();if(currentLimit)return limited(currentLimit,' Nothing was typed.');
  // Chat sites often render their Send control only after text is entered.
  // Check the composer here; verify the actual Send control after typing below.
  if(!findBox())return R('blocked','The composer is not ready. Nothing was typed.');
  // ---- last gate: server confirms not cancelled / paused ----
  const gate = await ask({ type: 'cq-gate', id: a.id, token: a.token });
  if (!gate?.ok) return R('aborted', 'Sending was cancelled at the final check: ' + (gate?.error || 'ChatQueue did not respond') + ' — nothing was typed.');

  box = findBox() || box;
  if (squash(textOf(box))) return R('blocked', 'The composer contained text just before sending. Nothing was typed.');
  const beforeUsers = users().length;
  const want40 = squash(a.message).slice(0, 40);
  // How many times our text appears on the page OUTSIDE the composer (independent of site-specific bubble selectors).
  const occ = () => {
    const count = t => { let n = 0, i = -1; while ((i = t.indexOf(want40, i + 1)) >= 0) n++; return n; };
    const c = findBox() || box;
    return count(squash(document.body?.innerText)) - (c ? count(squash(textOf(c))) : 0);
  };
  const occ0 = occ();
  const upBase = uploading();
  if (files.length) { const bad = await attachAll(); if (bad) return bad; box = findBox() || box; } 

  // ---- type ----
  const typed = () => squash(textOf(findBox() || box)) === squash(a.message);
  try {
    box.focus();
    if (!box.isContentEditable && 'value' in box) {
      const proto = box.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(box, a.message);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      const sel = getSelection(), range = document.createRange();
      range.selectNodeContents(box); range.collapse(false); sel.removeAllRanges(); sel.addRange(range);
      let ok = false;
      try {
        const dt = new DataTransfer(); dt.setData('text/plain', a.message);
        box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        await pause(300); ok = typed();
      } catch { ok = false; }
      if (!ok) {
        if (squash(textOf(box))) { range.selectNodeContents(box); sel.removeAllRanges(); sel.addRange(range); document.execCommand('delete'); }
        const lines = a.message.split('\n');
        lines.forEach((line, i) => { if (i) document.execCommand('insertParagraph'); if (line) document.execCommand('insertText', false, line); });
      }
    }
    await pause(400);
    if (!typed()) throw new Error('The text in the composer did not match the message.');
  } catch (e) {
    return R('blocked', 'Could not enter the text (' + e.message + '). Clear any leftover text manually. Nothing was sent.');
  }

  await waitUntil(a.sendAt); 
  // ---- press Send (waits while the previous answer is still being generated) ----
  let btn = null, activated = false, btnWait = Date.now();
  const until = Date.now() + 180_000 + Math.min(20 * 60_000, totalMB * 6000);
  let busySince = 0;
  while (Date.now() < until) {
    btn = anyVisible(cfg.stop) ? null : findIn(cfg.send, box);
    if (btn && files.length && !upBase && uploading()) {
      busySince = busySince || Date.now();
      if (Date.now() - busySince < 90_000 + totalMB * 6000) btn = null;   // still uploading; a stuck spinner is ignored after a long wait
    } else busySince = 0;
    if (btn) break;
    if (!activated && Date.now() > until - 165_000) { activated = true; await ask({ type: 'cq-activate' }); }
    if (!anyVisible(cfg.stop) && Date.now() - btnWait > 4000) {
      btnWait = Date.now();
      const lim = limitInfo();
      if (lim) { clearBox(findBox() || box); return limited(lim, ' Text was cleared from the composer.'); }
    }
    await pause(500);
  }
  const btnAt = Date.now(); 
  if (!btn && files.length) return R('blocked', 'File upload did not finish in time. Nothing was sent; text and files may remain in the composer.');
  if(!btn)return R('review','The Send button did not become ready; text may remain in the composer.');
  const finalGuard=guard();if(finalGuard)return R('review',finalGuard);
  const finalProblem=replyProblem();if(finalProblem)return {status:'review',...finalProblem};
  const ready=await ask({type:'cq-ready',id:a.id,token:a.token});if(!ready?.ok)return R('review','Final send authorization expired; text may remain in the composer.');
  btn.click();

  // ---- verify: several independent signals, because real sites change their markup ----
  let sawStop = false, nUsers = beforeUsers, nOcc = occ0, cleared = false;
  for (let i = 0; i < 40; i++) {
    await pause(500);
    const list = users();
    nUsers = list.length;
    const lastText = list.length ? squash(list[list.length - 1].innerText || list[list.length - 1].textContent) : '';
    const cur = findBox();
    cleared = !cur || !squash(textOf(cur));
    nOcc = occ();
    if (anyVisible(cfg.stop)) sawStop = true;
    const delay = btnAt - a.sendAt;
    const late = delay > 3000 ? ` (${Math.round(delay / 1000)} seconds late)` : '';
    const ok = 'Message appeared in the conversation' + late + '. Keep the tab open until the reply finishes.';
    if (nUsers > beforeUsers && (lastText.includes(want40) || cleared)) return R('sent', ok);
    if (nOcc > occ0 && cleared) return R('sent', ok);               // text now shows in the conversation, composer emptied
    if (cleared && sawStop) return R('sent', ok);                   // composer emptied and the model started answering
    if (i >= 5 && nUsers === beforeUsers && nOcc <= occ0 && !cleared) {
      const lim = limitInfo();
      if (lim) { clearBox(cur); return limited(lim, ' Text was cleared and the message was not sent.'); }
    }
    // An empty composer alone does not prove delivery.
  }
  const diag = ` [Diagnostics: user messages ${nUsers}/${beforeUsers}; page occurrences ${nOcc}/${occ0}; composer ${cleared ? 'empty' : 'filled'}; stop button ${sawStop ? 'seen' : 'not seen'}]`;
  return R('review', btn ? 'Send was clicked but delivery could not be confirmed. Check the conversation; the message will not be retried automatically.' + diag
                        : 'Send did not become available within 3 minutes (the previous reply may still be running). Check the composer.' + diag);
}

if (!globalThis.__chatqueueStandaloneListener) {
  globalThis.__chatqueueStandaloneListener = true;
  browser.runtime.onMessage.addListener(msg => {
    if (msg?.type === 'cq-page-task') return pageTask(msg.args);
  });
}
