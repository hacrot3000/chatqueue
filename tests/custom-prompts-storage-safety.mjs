import fs from 'node:fs';
import vm from 'node:vm';

const script = fs.readFileSync(new URL('../export/custom-prompts.js', import.meta.url), 'utf8');
const storageKey = 'cqs_saved_prompts_v1';
const legacyPrompt = {
  id: 'legacy-prompt-id',
  title: '既有提示詞',
  text: '這是升級前已經儲存的提示詞。',
  createdAt: 1700000000000,
  updatedAt: 1700000000000,
};

function createHarness({ initialStorage, failReads = false }) {
  const stored = structuredClone(initialStorage);
  const writes = [];
  const browser = {
    storage: {
      local: {
        async get(key) {
          if (failReads) throw new Error('Simulated Firefox storage read failure');
          return { [key]: structuredClone(stored[key]) };
        },
        async set(object) {
          writes.push(structuredClone(object));
          Object.assign(stored, structuredClone(object));
        },
      },
      onChanged: { addListener() {} },
    },
  };
  const document = {
    querySelector() { return null; },
    addEventListener() {},
    createElement() {
      return {
        style: {},
        setAttribute() {},
        addEventListener() {},
        click() {},
        remove() {},
      };
    },
    documentElement: { appendChild() {} },
  };
  const window = {};
  const context = vm.createContext({
    window,
    document,
    browser,
    chrome: undefined,
    navigator: {},
    globalThis: null,
    console,
    Date,
    Math,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Promise,
    Blob,
    URL: { createObjectURL() { return 'blob:test'; }, revokeObjectURL() {} },
    setTimeout,
    clearTimeout,
    structuredClone,
  });
  context.globalThis = context;
  vm.runInContext(script, context, { filename: 'custom-prompts.js' });
  return { api: window.__CQS_CUSTOM_PROMPTS__, stored, writes };
}

// A normal extension update must read the existing v1 key and append to it,
// rather than treating the library as new or moving it to a different key.
const upgrade = createHarness({ initialStorage: { [storageKey]: [legacyPrompt] } });
await upgrade.api.loadPrompts();
if (upgrade.api.getPrompts().length !== 1 || upgrade.api.getPrompts()[0].id !== legacyPrompt.id) {
  throw new Error('existing saved prompts were not restored from the unchanged storage key');
}
await upgrade.api.savePrompt({ title: '新增提示詞', text: '升級後新增的提示詞。' });
if (upgrade.stored[storageKey].length !== 2 || upgrade.stored[storageKey][0].id !== legacyPrompt.id) {
  throw new Error('saving after upgrade overwrote the pre-existing prompt');
}
if (upgrade.api.storageKey !== storageKey) throw new Error('saved prompt storage key changed');

// If Firefox storage cannot be read, fail closed. Never persist an empty
// library over data that may still be present in browser.storage.local.
const originalData = { [storageKey]: [legacyPrompt] };
const failedRead = createHarness({ initialStorage: originalData, failReads: true });
await failedRead.api.loadPrompts().catch(() => undefined);
let saveRejected = false;
let importRejected = false;
let exportRejected = false;
try {
  await failedRead.api.savePrompt({ title: 'Must not overwrite', text: 'Should never be written.' });
} catch {
  saveRejected = true;
}
try {
  await failedRead.api.importPrompts({ prompts: [{ id: 'new', title: 'New', text: 'New' }] });
} catch {
  importRejected = true;
}
try {
  await failedRead.api.exportPrompts();
} catch {
  exportRejected = true;
}
if (!saveRejected || !importRejected || !exportRejected) {
  throw new Error('storage read failure did not block save/import/export');
}
if (failedRead.writes.length !== 0) throw new Error('storage write occurred after a failed read');
if (JSON.stringify(failedRead.stored) !== JSON.stringify(originalData)) {
  throw new Error('existing storage changed after a failed read');
}

console.log(JSON.stringify({
  ok: true,
  existingPromptSurvivedUpgrade: true,
  savedPromptCountAfterUpgrade: upgrade.stored[storageKey].length,
  failedReadBlocksWrites: true,
}));
