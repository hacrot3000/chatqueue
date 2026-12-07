// Capture the current production drawer in an offline browser fixture.
// Run: npm install --no-save --package-lock=false playwright && npx playwright install chromium
//      node tools/capture-readme-screenshots.mjs
import { chromium } from "playwright";
import { readFile, mkdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = p => readFile(resolve(root, p), "utf8");
const manifest = JSON.parse(await read("manifest.json"));
const output = resolve(root, "docs/screenshots");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.CQS_CAPTURE_CHROME ? { executablePath: process.env.CQS_CAPTURE_CHROME } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1320 }, deviceScaleFactor: 1.5, locale: "en-US", timezoneId: "UTC", colorScheme: "light" });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://chatqueue.invalid") return route.abort();
    if (url.pathname === "/c/readme-demo") return route.fulfill({ contentType: "text/html", body: '<!doctype html><html lang="en"><head><meta charset="utf-8"><style>html,body{margin:0;background:#fff;font-family:Arial,sans-serif}</style></head><body><main></main></body></html>' });
    if (url.pathname === "/icons/icon-32.png") return route.fulfill({ path: resolve(root, "icons/icon-32.png"), contentType: "image/png" });
    return route.abort();
  });
  await page.goto("https://chatqueue.invalid/c/readme-demo");
  await page.evaluate(manifest => {
    const prompts = [
      {id:"review",title:"Review changes",text:"Review the current implementation and fix reproducible issues."},
      {id:"tests",title:"Run regression tests",text:"Run the relevant regression tests and report failures."}
    ];
    const store = {cqs_saved_prompts_v1:prompts};
    globalThis.browser = {
      i18n: {getUILanguage: () => "en-US"},
      runtime: {getManifest: () => manifest, getURL: path => new URL(path,location.origin).href, onMessage:{addListener(){}}, sendMessage: async () => {throw new Error("Runtime actions are disabled in the screenshot fixture");}},
      storage: {local: {get: async keys => typeof keys === "string" ? {[keys]:store[keys]} : {...store}}, onChanged:{addListener(){}}}
    };
  }, manifest);
  for (const css of manifest.content_scripts[0].css) await page.addStyleTag({path: resolve(root,css)});
  for (const js of ["i18n.js","queue-settings.js","export/conversation-export.js","export/custom-prompts.js"]) await page.addScriptTag({path:resolve(root,js)});
  const source = await read("content.js");
  const startup = /registerContentRuntimeMessages\(\);\s*init\(\);\s*\}\)\(\);\s*$/;
  if (!startup.test(source)) throw new Error("Content startup changed; update the offline fixture.");
  // Replace only the startup calls in the in-memory copy. All markup, CSS,
  // render functions, labels and enabled/disabled logic are production code.
  const fixture = source.replace(startup, `
    window.captureReadmeDrawer = (tab, dark) => {
      state.initialized = true;
      state.tabId = 1;
      state.scopeKey = getScopeKeyForLocation();
      state.maxQueue = 20;
      state.queue = [
        {id:"demo-1",kind:"regular",status:"pending",text:"Review the current implementation and fix reproducible issues.",repeatRemaining:1},
        {id:"demo-2",kind:"regular",status:"pending",text:"Continue with the remaining work.",repeatRemaining:8},
        {id:"demo-3",kind:"regular",status:"pending",text:"Run the relevant regression tests.",repeatRemaining:"unlimited"}
      ];
      state.pausedReason = "stopped";
      state.autoStopEnabled = true;
      state.newConversationMessage = "Continue from the latest HANDOFF document.\\nVerify the current branch and the last completed checkpoint.\\nDo not repeat completed tasks.";
      state.queueStartAt = Date.now()+3600000;
      state.scheduleItems = [{id:"demo-schedule",status:"scheduled",scheduledAt:Date.now()+7200000,text:"Summarize the changes and remaining limitations."}];
      state.managerTab=tab;
      state.managerOpen=true;
      state.managerDirty=true;
      renderUi();
      document.documentElement.classList.toggle("dark",dark);
      const manager=ensureManager();
      manager.dataset.cqsTheme=dark?"dark":"light";
      manager.querySelector('[data-cqs-tab-panel="'+tab+'"]').scrollTop=0;
    };
  })();`);
  await page.addScriptTag({content:fixture});
  await page.evaluate(() => window.__CQS_CUSTOM_PROMPTS__.loadPrompts());
  for (const [tab, dark, name, expected] of [
    ["queue",false,"queue","Repeat remaining"],
    ["rollover",false,"rollover","Effective Start message"],
    ["automation",false,"automation","One-time scheduled sends"],
    ["tools",false,"tools","Download full conversation Markdown"],
    ["queue",true,"queue-dark","Repeat remaining"]
  ]) {
    await page.evaluate(([tab,dark]) => window.captureReadmeDrawer(tab,dark),[tab,dark]);
    const panel=page.locator('#cqs-manager [data-cqs-tab-panel="'+tab+'"]');
    await panel.getByText(expected,{exact:false}).first().waitFor({state:"visible"});
    await page.locator("#cqs-manager img.cqs-manager-icon").evaluate(img => img.decode());
    await page.waitForTimeout(250);
    const overflow=await panel.evaluate(el => el.scrollHeight > el.clientHeight + 3);
    if (overflow) throw new Error("Screenshot would truncate "+tab+"; increase viewport height.");
    await page.locator("#cqs-manager").screenshot({path:resolve(output,name+".png"),animations:"disabled"});
  }
  if (errors.length) throw new Error(errors.join("\n"));
  console.log("Captured five production UI screenshots in docs/screenshots.");
} finally { await browser.close(); }
