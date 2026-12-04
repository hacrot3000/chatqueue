(() => {
  const DEFAULT_LIMIT = 10;
  const MIN_LIMIT = 1;
  const MAX_LIMIT = 500;
  const isValidLimit = value => Number.isInteger(value) && value >= MIN_LIMIT && value <= MAX_LIMIT;
  const normalizeLimit = value => isValidLimit(value) ? value : DEFAULT_LIMIT;
  globalThis.CQS_QUEUE_SETTINGS = Object.freeze({
    key: "cqs_queue_limit_v1",
    defaultLimit: DEFAULT_LIMIT,
    minLimit: MIN_LIMIT,
    maxLimit: MAX_LIMIT,
    isValidLimit,
    normalizeLimit,
  });
})();
