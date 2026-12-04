'use strict';
// Local attachment store shared by the extension dashboard and background page.
const CQFiles = (() => {
  const DB = 'chatqueue-files-v1', STORE = 'files';
  const open = () => new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
  const tx = async (mode, action) => {
    const db = await open();
    try { return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode), s = t.objectStore(STORE), r = action(s);
      let value;
      r.onsuccess = () => { value = r.result; };
      t.oncomplete = () => resolve(value);
      t.onabort = () => reject(t.error || new Error('File storage did not complete.'));
      t.onerror = () => reject(t.error || new Error('File storage error.'));
    }); } finally { db.close(); }
  };
  const put = async file => {
    const id = crypto.randomUUID();
    await tx('readwrite', s => s.put({ id, name:file.name, type:file.type || 'application/octet-stream', size:file.size, blob:file, createdAt:Date.now() }));
    return { id, name:file.name, mime:file.type || 'application/octet-stream', size:file.size };
  };
  const get = id => tx('readonly', s => s.get(id));
  const remove = id => tx('readwrite', s => s.delete(id));
  const list = () => tx('readonly', s => s.getAll());
  // An attachment picked in the still-open composer has no job reference yet.
  // Keep such drafts for seven days; clean up only old unreferenced files.
  const prune = async keep => { const old=Date.now()-7*86400000;for (const f of await list()) if (!keep.has(f.id) && f.createdAt<old) await remove(f.id); };
  return { put, get, remove, list, prune };
})();
