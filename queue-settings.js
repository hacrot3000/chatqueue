(() => {
  const DEFAULT_LIMIT = 10;
  const MIN_LIMIT = 1;
  const MAX_LIMIT = 500;
  const isValidLimit = value => Number.isInteger(value) && value >= MIN_LIMIT && value <= MAX_LIMIT;
  const normalizeLimit = value => isValidLimit(value) ? value : DEFAULT_LIMIT;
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
    key: "cqs_queue_limit_v1",
    defaultLimit: DEFAULT_LIMIT,
    minLimit: MIN_LIMIT,
    maxLimit: MAX_LIMIT,
    isValidLimit,
    normalizeLimit,
  });
})();
