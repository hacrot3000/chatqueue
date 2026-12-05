(() => {
  const DEFAULT_LIMIT = 10;
  const MIN_LIMIT = 1;
  const MAX_LIMIT = 500;
  const isValidLimit = value => Number.isInteger(value) && value >= MIN_LIMIT && value <= MAX_LIMIT;
  const normalizeLimit = value => isValidLimit(value) ? value : DEFAULT_LIMIT;
  const key = "cqs_queue_limit_v1";
  const recordKey = "cqs_queue_limit_config_v2";
  const keys = Object.freeze([key,recordKey]);
  // Versioned global configuration is independent of all conversation scopes.
  // Prefer it to the compatibility mirror, including an explicitly saved 10.
  function readLimit(values, previous = null) {
    const record = values?.[recordKey];
    if (record?.schemaVersion === 2 && isValidLimit(record.limit)) return {limit:record.limit,source:"record"};
    const legacy = values?.[key];
    if (isValidLimit(legacy)) return {limit:legacy,source:"legacy"};
    if (isValidLimit(previous)) return {limit:previous,source:"memory"};
    if (record != null || legacy != null) return {limit:null,source:"invalid"};
    return {limit:DEFAULT_LIMIT,source:"default"};
  }
  function limitWrite(limit) {
    if (!isValidLimit(limit)) throw new RangeError("Invalid queue limit");
    return {[key]:limit,[recordKey]:{schemaVersion:2,limit}};
  }
  function getStoredValues(api, callbackStyle=false) {
    if (!callbackStyle) return api.storage.local.get(keys);
    return new Promise((resolve,reject)=>api.storage.local.get(keys,result=>{
      if (api.runtime.lastError) reject(new Error("Queue configuration read failed"));
      else resolve(result);
    }));
  }
  // A Firefox add-on reload can leave old DOM elements behind with dead
  // listeners. Ownership is kept in this isolated world, not a DOM attribute.
  function getOwnedElement(doc, id, owned) {
    const node = doc.getElementById(id);
    if (!node || owned.has(node)) return node;
    node.remove();
    return null;
  }
  globalThis.CQS_QUEUE_SETTINGS = Object.freeze({
    getOwnedElement,
    key,
    recordKey,
    keys,
    readLimit,
    limitWrite,
    getStoredValues,
    defaultLimit: DEFAULT_LIMIT,
    minLimit: MIN_LIMIT,
    maxLimit: MAX_LIMIT,
    isValidLimit,
    normalizeLimit,
  });
})();
