<div align="center">
  <img src="./icons/icon-128.png" alt="ChatGPT Queue Sender icon" width="112" height="112">

# ChatGPT Queue Sender — ChatQueue

**A local-first Firefox extension for sequential prompts, repeated tasks, scheduled queues, and conversation handoff on ChatGPT.**

**Version 0.9.69 · Manifest V3 · Desktop-first · English / Chinese UI**

[GitHub repository](https://github.com/hacrot3000/chatqueue/) · [Screenshots](#screenshots) · [Installation](#installation) · [Quick start](#quick-start) · [Automatic conversation handoff](#automatic-conversation-handoff) · [Privacy and security](#privacy-and-security) · [Troubleshooting](#troubleshooting)
</div>

## Screenshots

The unified Queue Manager brings queued prompts, automatic conversation rollover, scheduling, Auto Stop, and export tools into a single drawer. Click any image to view it at full resolution.

<table>
  <tr>
    <td align="center" width="50%"><strong>Queue</strong><br>Sequential prompts, repeat counts and Unlimited</td>
    <td align="center" width="50%"><strong>Automation</strong><br>Auto Stop, queue start time and scheduled sends</td>
  </tr>
  <tr>
    <td align="center"><a href="./docs/screenshots/queue.png"><img src="./docs/screenshots/queue.png" alt="Queue Manager: queued messages and repeat controls" width="380"></a></td>
    <td align="center"><a href="./docs/screenshots/automation.png"><img src="./docs/screenshots/automation.png" alt="Automation: Auto Stop and scheduling controls" width="380"></a></td>
  </tr>
  <tr>
    <td align="center"><strong>Rollover</strong><br>Continuation prompt and recovery policy</td>
    <td align="center"><strong>Tools</strong><br>Markdown, ZIP, saved prompts and diagnostics</td>
  </tr>
  <tr>
    <td align="center"><a href="./docs/screenshots/rollover.png"><img src="./docs/screenshots/rollover.png" alt="Rollover: Start message editor and effective prompt" width="380"></a></td>
    <td align="center"><a href="./docs/screenshots/tools.png"><img src="./docs/screenshots/tools.png" alt="Tools: exports, saved prompts and diagnostics" width="380"></a></td>
  </tr>
</table>

<details>
  <summary>Dark mode screenshot</summary>
  <p align="center"><a href="./docs/screenshots/queue-dark.png"><img src="./docs/screenshots/queue-dark.png" alt="Queue Manager in dark mode" width="380"></a></p>
</details>

*Captured from the v0.9.61 production UI code in Chromium using an isolated, offline demo fixture with sample prompts and schedules. These are not design mockups or live ChatGPT account screenshots. The [capture script](tools/capture-readme-screenshots.mjs) documents how to regenerate the images.*

> [!NOTE]
> [ChatQueue](https://github.com/hacrot3000/chatqueue/) is an independently maintained third-party Firefox extension, based on ChatGPT Queue Sender. It is not an official OpenAI product and does not require an OpenAI API key. Download or build the current version from this repository; the original upstream Firefox Add-ons listing is a separate distribution and may not include these changes.

The full English add-on listing text is maintained in [ADDON_DESCRIPTION.md](ADDON_DESCRIPTION.md). AMO listing metadata must be published separately by the listing owner.

## Overview

Prepare prompts once and let ChatQueue submit them through the existing ChatGPT composer, in order, as the current response finishes. It is designed for long coding, review, research, and other multi-step workflows that would otherwise require repeatedly returning to the same browser tab.

## Features

| Feature | Description |
| --- | --- |
| Sequential message queue | Submit one prompt at a time after conservative completion checks. |
| Configurable queue capacity | Default 10 entries; configurable from 1 to 500 per conversation. |
| Repeated messages | Set 1–1,000 remaining sends or Unlimited per entry without duplicating its text. |
| Queue start time | Delay the beginning of the entire queue until a selected local date and time. |
| One-time scheduled send | Schedule a single prompt separately using Firefox background alarms. |
| Automatic conversation handoff | Detect the conversation-length warning, open a new chat in the verified Project, submit a configured handoff prompt, and continue unsent work. |
| Handoff recovery | Keep interrupted transfers visible; recover the original queue or return to the original chat. |
| Chat and Work compatibility | Recognize supported normal Chat and Work completion states; wait for active work and user-input requests. |
| Conversation isolation | Separate queues for individual conversations and new-chat drafts. |
| Multi-tab execution | Run different conversations independently, with a renewable ownership lease to prevent competing senders in the same conversation. |
| Queue Manager | Edit, reorder, copy, delete, undo additions, stop, resume, retry, and change repeat counts. |
| Automatic retry | Bounded retries of recognized native ChatGPT error controls and recovery from eligible queue-lock interruptions. |
| Completion alerts | Configurable sounds and Firefox/system notifications, including inactive-tab-only alerts. |
| Saved prompts | Reusable local prompt library with JSON backup and merge-based import. |
| Export & Transfer | Markdown export, Beta ZIP archive with selected attachments, and editable handoff instructions. |
| File downloads | Direct download controls and a latest-response files panel; generation timer while a response is active. |
| Local diagnostics | Structural, redacted troubleshooting snapshots and JSON export. |
| UI integration | Light/dark theme synchronization, compact controls, English and Chinese localization. |

## Installation

### Requirements

- Firefox Desktop 140 or later. The Android manifest declares Firefox 142 or later, but the modified UI and recovery workflows are desktop-oriented and have not been comprehensively validated on Android.
- Git and Python 3.8 or later for the macOS/Linux source build script; `curl` is optional for downloading the standalone installer.
- Node.js 18 or later for regression scripts (a current supported Node.js release is recommended).
- Mozilla `web-ext` for optional automatic temporary loading into a dedicated development profile.

### Standalone install / update (macOS/Linux)

Download only [update-then-build.sh](https://raw.githubusercontent.com/hacrot3000/chatqueue/main/update-then-build.sh) and run it, or use these commands in the directory where you want to keep the installer:

```bash
curl -fL -o update-then-build.sh https://raw.githubusercontent.com/hacrot3000/chatqueue/main/update-then-build.sh
bash update-then-build.sh
```

The installer checks for Git and Python 3.8+, clones `main` into `chatqueue/` next to the downloaded script on a fresh installation, or reuses and fast-forward updates an existing ChatQueue checkout. Both Firefox and Chrome are built automatically. No Node.js, sudo, API key or browser login is required for the build. To update, run the same script again; no need to download it again. A copy in the checkout root (or a downloaded copy invoked from that root) uses the existing repository and preserves its current branch. The installer refuses unrelated or nonempty non-repository destinations and detached HEADs; it does not reset local changes or force-merge divergent branches.

The output paths are printed after a successful build. Browser extension loading is manual because the packages are unsigned.

### Load in your existing Firefox profile

The Firefox build creates:

- `dist/unpacked/` — the staged extension source.
- `dist/chatgpt-queue-sender-0.9.61-local.xpi` — an unsigned local package (the filename follows the manifest version).

1. Open `about:debugging#/runtime/this-firefox` in Firefox.
2. Click **Load Temporary Add-on**.
3. Select `dist/unpacked/manifest.json` in your checkout.
4. Open or refresh [chatgpt.com](https://chatgpt.com/) (the legacy `chat.openai.com` host is also declared).
5. Look for the queue button beside the composer controls.

> [!IMPORTANT]
> The locally modified XPI is unsigned. Standard Firefox release builds require a valid Mozilla signature for permanent installation. A temporary add-on must be loaded again after Firefox exits. Build from current source rather than relying on old checked-in XPI files or signatures. This repository does not claim a Mozilla-signed release of the current local build.

### Build Firefox and Chrome together

From the existing checkout, run:

```bash
bash update-then-build.sh
```

This is the same standalone installer. In a checkout, it fast-forward updates the current branch and builds both targets from the same manifest version. Existing Firefox paths are unchanged. Chrome 116+ uses a separate generated manifest, service worker and private offscreen download helper.

| Target | Package | Unpacked directory |
| --- | --- | --- |
| Firefox | `dist/chatgpt-queue-sender-0.9.61-local.xpi` | `dist/unpacked/` |
| Chrome / Chromium | `dist/chatgpt-queue-sender-0.9.61-chrome.zip` | `dist/chrome-unpacked/` |

To build only Chrome, run `bash tools/install-chrome.sh --build-only`. Open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose `dist/chrome-unpacked/`. After updates, use the extension's Reload control and refresh ChatGPT. The ZIP is an unsigned package, not a signed Chrome Web Store release. Browser storage is separate; existing Firefox queues are not automatically imported. Chrome incognito is disabled pending dedicated isolation testing. The Chrome-only offscreen permission prepares authenticated file downloads with redirects rejected; it is not added to Firefox. Chrome support is preliminary until live browser acceptance tests pass.

### Optional: launch a dedicated development profile

```bash
npm install -g web-ext
bash tools/install-firefox.sh --run
```

The script builds the extension and launches Firefox with a temporary add-on. Keep the terminal running. Sign in to ChatGPT in the dedicated profile when needed.

| Platform | Default development profile |
| --- | --- |
| macOS | `~/Library/Application Support/ChatQueueDev/FirefoxProfile` |
| Linux | `${XDG_DATA_HOME:-$HOME/.local/share}/chatqueue-dev/firefox-profile` |

Use `CQS_FIREFOX_PROFILE` to choose a separate, unused development profile, or `CQS_FIREFOX_BINARY` to select a Firefox executable. If automatic launching encounters a profile permission error, use `--build-only` and manually load the extension instead. Do not disable Firefox signature enforcement or point `web-ext` at an active production profile.

### Update an existing checkout

```bash
bash update-then-build.sh
```

Click **Reload** for the temporary extension in `about:debugging`, then refresh **all** open ChatGPT tabs so they use the same version of the queue and locking logic. Do not clear extension storage as a routine update step. If the extension reports a storage fault, copy any unsaved prompts before reloading.

## Quick start

1. Type a prompt in the ChatGPT composer.
2. Click the extension queue button instead of ChatGPT’s native Send button.
3. Add more prompts while the current response runs. The queue starts automatically when its readiness checks pass, unless paused or scheduled for later.
4. Click **Manage** on the queue preview to inspect or edit pending entries. Right-clicking the queue button, or clicking it with an empty composer, also opens the manager.

To enqueue multiple separate prompts at once, use a standalone `---` line between them:

```text
Review the current implementation and fix reproducible issues.
---
Run the relevant regression tests.
---
Summarize the changes and remaining limitations.
```

The extension waits for a response to complete before processing the next prompt. An enabled Send button alone does not establish completion.

### Add or edit queued messages

Click **+ Queue current input** to queue the native composer contents as before. If the composer is empty, a multiline editor opens in the Queue tab; enter text and choose **Add to queue**, or **Cancel**. This does not modify the native composer. Use a line containing `---` to separate multiple messages.

Each unsubmitted queue row has an **Edit** button. Edit the message in the multiline editor, then choose **Save changes** or **Cancel**. Its repeat count, including Unlimited, and queue position remain unchanged. A running head, prepared or submitted message, and frozen rollover Start message cannot be edited. Later pending rows can be edited while the queue is running. **Move up** and **Move down** also work during a running queue for adjacent pending, unsubmitted rows. The active head and frozen rollover Start message stay in place; prepared, submitted and uncertain rows cannot be moved or crossed. Button availability follows the live queue state, and reordering preserves every row's text, repeat count and submission state.

### Repeat a message

Open Queue Manager and adjust **Repeat remaining** using the minus/plus buttons or the numeric input. The default is 1; enter any integer from 1 to 1,000. Changes are saved automatically; direct numeric input commits when changed, on Enter, or when leaving the field. No Save button is needed.

For example, queue `Continue` once and set its repeat count to `100`. This represents 100 sequential sends in one queue slot. Each confirmed completed attempt reduces the count by one; subsequent entries wait until the repetitions finish. Select **∞** for Unlimited, which remains at the head until stopped, deleted when stopped, or changed to a finite count. Click Unlimited again to return to 1 remaining send. Unlimited survives reloads and conversation rollover; the handoff is always sent once before the repeated message. Regular queue readiness and response-completion waits have no elapsed-time deadline. Technical send acknowledgement, scheduled sends, and lease checks retain their own safety bounds.

The count includes the current in-progress attempt. Unconfirmed submissions are not automatically replayed. Repetitions not yet attempted can move to a new conversation during handoff. The automatically generated rollover entry itself is single-shot.

### Configure queue capacity

Open the Firefox toolbar extension popup. Under **Maximum queue messages**, enter a value from 1 to 500, then click **Save** or press Enter. Lowering the limit does not truncate an existing queue. Repeat counts do not consume additional entry slots. This setting is unrelated to ChatGPT account usage limits.

## Scheduling

| Mode | How it works |
| --- | --- |
| Queue start time | A one-time gate for the regular queue; after the first start, entries follow ordinary sequential sending. |
| One-time scheduled send | An independent scheduled prompt, triggered by a Firefox background alarm. |

### Delay the entire queue

Open Queue Manager, set **Queue start time**, and click **Schedule start** before adding prompts. You may schedule an empty queue and fill it later. **Start now** removes the delay, while **Cancel & pause** cancels the deadline without starting the queue. Existing errors, manual stops, and uncertain submissions are not bypassed.

Times use the browser’s local clock. Keep the matching ChatGPT tab and Firefox running. A delayed queue can start after the deadline when its tab resumes; the feature does not wake a sleeping computer or guarantee exact-time execution.

### Schedule one independent message

Type a prompt and press and hold the queue button (about 0.7 seconds). Edit the prompt and select a date/time in the scheduled-send panel, then confirm. Scheduled entries appear in Queue Manager. Firefox uses an alarm to attempt the send in the bound conversation and reports success or failure locally.

This is not a recurring alarm. A missing target tab, active work, an existing manual draft, or an unavailable lock can prevent the send. An alarm more than two minutes late is marked failed rather than silently sending an outdated message. Firefox cannot send prompts while fully closed.

## Automatic conversation handoff

For long-running Project conversations, configure a continuation prompt in advance:

1. Open Queue Manager.
2. Below **Queue start time**, find **Start new conversation messages**.
3. Enter the handoff instructions and click **Save**. Leave the field empty to disable automatic handoff.

Example for a coding workflow:

```text
Continue the project from the latest HANDOFF document in the repository.
Read the current branch and verify the last completed checkpoint.
Do not repeat completed tasks. Continue the remaining work and update the handoff.
```

When ChatGPT displays its native maximum conversation length warning, ChatQueue is designed to:

```mermaid
flowchart TD
    A[Conversation length warning] --> B[Persist source queue and transfer journal]
    B --> C[Open Start new chat]
    C --> D{Verified empty draft in same Project?}
    D -->|Yes| E[Transfer remaining queue and settings]
    E --> F[Send configured handoff prompt once]
    F --> G[Wait for completion and continue queue]
    D -->|No| H[Preserve source and expose recovery controls]
    H --> D
```

The extension prefers the native **Start new chat** control. It validates the Project ID, destination scope, and empty composer/transcript before transferring. Where supported, a generic home or same-Project intermediate page can be redirected once to the recorded Project landing page. The handoff prompt and unattempted queue entries are carried forward; previously submitted but unresolved attempts stay in the original conversation for review.

If automatic transfer cannot be verified, use **Recover queue** on the preview bar or in Queue Manager. **Original chat** returns to the recorded source. A pending transfer remains visible even when the current draft has no queue entries. Do not add a replacement queue or delete the original one while recovery is pending.

> [!WARNING]
> Automatic handoff is limited to verifiable ChatGPT Project routes and same-tab continuation. It does not merge into an existing conversation or an occupied draft, generate a complete conversation summary automatically, or bypass account quotas. The 10-minute automatic transfer window can be refreshed through explicit recovery. Changes to ChatGPT routing or UI can still require manual recovery.

## Queue safety and multi-tab behavior

Queue state is scoped by conversation ID, or by browser tab for a new draft. Different conversations can run concurrently. Tabs viewing the same conversation coordinate through extension-local leases, with a 180-second expiry and 10-second renewal attempts. Ownership is checked again before sending and active queue commits are fenced against expired owners.

The queue preserves manual composer drafts, checks response identities and completion evidence, and attempts to recover from eligible lease interruptions by rereading persisted state. It records a sending marker before submission. If submission is ambiguous after an interruption, review the actual conversation before choosing Retry; a blind retry may duplicate a message.

Work support uses recognized native task-turn states and checks for visible activity, approvals, and user-input controls. It does not automatically grant permissions or approve actions. **Stop** pauses future queue sends rather than canceling ChatGPT’s current response; **Resume** continues a stopped queue, and **Retry** handles errors subject to safety checks.

## Saved prompts, exports, and notifications

Open **Export & Transfer** near the ChatGPT header for reusable prompts, exports and manual handoff tools. The saved prompt library is shared across conversations, with no fixed 30-entry cap (browser storage quotas still apply). Add, edit, sort, copy, or enqueue prompts; export a JSON backup and import by merging prompt IDs rather than replacing the entire library.

- **Markdown:** export the available conversation branch with message order, headings, code, tables, links, and visible attachment information.
- **ZIP archive (Beta):** review attachment selections and versions, then create a local archive containing Markdown, `User Uploads/`, `Provided by ChatGPT/`, and `export-report.txt`. Unavailable or expired files may fail independently and are recorded in the report.
- **Manual conversation handoff:** preview/edit a structured handoff instruction, queue it in the current chat, then copy the resulting summary. This is separate from automatic rollover using a preconfigured prompt.
- **Direct downloads:** download assistant-provided files and images without always opening the native preview. The latest-response panel also provides file shortcuts and a generation timer. Automatic file discovery scans local DOM; ambiguous metadata is resolved when needed for a requested download.

Use the toolbar popup to enable completion sounds or desktop notifications, restrict completion alerts to inactive tabs, or test alerts. One-time scheduled-send result notifications are separate from general completion preferences.

## Privacy and security

The active extension is local-first. It is designed without a developer-operated backend, analytics, telemetry, advertising SDKs or remotely loaded executable code. Queue contents, saved prompts, schedules, transfer journals and diagnostic state are stored in Firefox extension storage. User-authorized prompts are submitted to ChatGPT through its existing UI and are subject to the service’s own data handling.

| Permission | Purpose |
| --- | --- |
| `storage` | Local queue, settings, locks, saved prompts, schedules and recovery data. |
| `alarms` | Trigger one-time scheduled sends. |
| `notifications` | Local completion and scheduling alerts. |
| `downloads` | User-requested file downloads. |
| Host permissions | ChatGPT, OpenAI and oaiusercontent HTTPS hosts for conversation/attachment functionality. |

The manifest declares no required data collection and does not request `cookies` or `webRequest`. Authenticated conversation API calls for export/download use the signed-in ChatGPT session, with same-origin checks and redirect rejection. Background archive/download operations validate sender and allowed destinations. Authenticated downloads avoid passing authorization headers to uncontrolled download-manager redirects; normal signed CDN downloads may follow ordinary browser redirects. Storage failures stop unsafe queue execution instead of falling back to website localStorage.

This is not a claim of a complete network sandbox or a formal security audit. Exports can contain private chat content and attachments, and remain the user’s responsibility. Review exported files and diagnostics before sharing.

See [Security and web compatibility](SECURITY_WEB_COMPAT.md) for the review record. **The existing `PRIVACY.md` describes an earlier imported extension, not the current runtime; this section documents the active implementation.**

## Manual paste recovery

ChatQueue handles trusted plain-text paste events only in recognized ChatGPT composers. Up to 4,000 characters and 80 lines are inserted as plain text at the current selection; larger pastes become a UTF-8 TXT file without filling the editor. Actual clipboard files/images remain native. If one compatible native file input is available in the current composer, the extension hands the TXT to it once; verify the attachment chip. Otherwise use **Save TXT** and the native + upload button. The local backup remains until dismissed; save it before reloading. The text-only queue/scheduled sender does not send manual attachments. Dismiss the backup after the file has been handled and retry the queue. Clipboard content is not stored in extension storage or diagnostics. If the plain-text native insertion command is unsupported and has not edited the draft, the original paste is left to ChatGPT.

## Troubleshooting

| Symptom / status | Action |
| --- | --- |
| `Future sending stopped` | Click **Resume** on the queue preview or in Queue Manager. |
| `Sending paused` | Inspect the displayed reason; resolve the problem before Retry. |
| `composer-draft` | Preserve or clear the manual draft, then retry. |
| `completion-control-missing` / `assistant-response-missing` | Confirm the response is actually finished; export diagnostics if waiting persists. |
| `owned-by-another-tab` | Let the owning tab finish, or stop its queue before resuming here. |
| `lease-lost` / `runtime-disconnected` | Allow recovery, or reload the extension and refresh all tabs if the runtime is disconnected. Review any uncertain submission first. |
| `target-project-unverified` | Use **Recover queue** or **Original chat**. Do not recreate the original queue or clear storage. |
| `handoff-missing` | Save the continuation prompt in the source conversation. |
| Storage failure | Copy unsaved prompts before reload; avoid destructive storage resets. |

### Export a diagnostic report

Use **Manage → Export diagnostics** for a fresh report, or **Export last diagnostics** in the toolbar popup for the latest automatically captured report. The diagnostics are designed to include bounded structural DOM attributes, wait reasons, queue counts, lock state and handoff verification flags without raw conversation text, prompts, credentials or full conversation URLs. Reports stay local unless you choose to share them.

For a bug report, include the extension version, Firefox version, OS, Chat or Work mode, steps to reproduce, and redacted diagnostics. Use the [repository issue tracker](https://github.com/hacrot3000/chatqueue/issues).

## Development and validation

The local build is dependency-light. There is no upstream npm package manifest or AMO publishing pipeline in this repository. Use the actual local scripts:

```bash
# Source-level regression checks
node tests/security-smoke.cjs

# Security smoke suite plus five imported regression scripts
bash tools/test-upstream-regressions.sh

# Rebuild and validate the unsigned XPI structure, CRC and manifest
bash tools/install-firefox.sh --build-only
```

The v0.9.25 review recorded **177 passing smoke checks in an isolated JavaScript simulation**. This is not equivalent to running the full suite in native Node.js or testing all features in a live Firefox session. Run the commands on a development machine and verify ordinary Chat, Work, two concurrent tabs, interrupted submissions, repeat counts, scheduling, Project handoff/recovery, export and downloads before distributing a build.

```text
.
├── manifest.json
├── background.js
├── content.js
├── content.css
├── queue-settings.js
├── i18n.js
├── _locales/
├── icons/
├── popup/
├── export/
├── tests/
├── tools/
│   ├── install-firefox.sh
│   └── test-upstream-regressions.sh
└── dist/                     # generated/staged build output
```

## Documentation

| Document | Topic |
| --- | --- |
| [QUEUE_LIMIT.md](QUEUE_LIMIT.md) | Configurable queue capacity |
| [QUEUE_REPEAT.md](QUEUE_REPEAT.md) | Per-message repetition |
| [QUEUE_START_TIME.md](QUEUE_START_TIME.md) | Delayed queue start |
| [QUEUE_ROLLOVER.md](QUEUE_ROLLOVER.md) | Project continuation and recovery |
| [QUEUE_LEASE.md](QUEUE_LEASE.md) | Multi-tab locking and interruption recovery |
| [QUEUE_READINESS.md](QUEUE_READINESS.md) | Queue readiness checks |
| [WORK_COMPAT.md](WORK_COMPAT.md) | ChatGPT Work support |
| [QUEUE_DIAGNOSTICS.md](QUEUE_DIAGNOSTICS.md) | Local troubleshooting and installation |
| [SECURITY_WEB_COMPAT.md](SECURITY_WEB_COMPAT.md) | Security review and compatibility changes |
| [UPSTREAM_SYNC.md](UPSTREAM_SYNC.md) | Upstream provenance and imported tests |

These technical notes record individual development stages; some branch instructions or earlier version numbers are historical. The current manifest and this README describe the merged `main` build.

## Recent changes

| Version | Highlights |
| --- | --- |
| 0.9.25 | Project ID normalization, persistent transfer visibility and manual recovery. |
| 0.9.24 | Recognize native `aside[role="alert"]` conversation-limit banners. |
| 0.9.23 | Persistent per-entry repetition counts and rollover of unattempted repetitions. |
| 0.9.22 | Longer leases, hidden-tab recovery and ownership-checked queue commits. |
| 0.9.21 | Improved native limit-warning recognition and transfer diagnostics. |
| 0.9.20 | Resume/Retry on the queue preview and accessible Manager controls. |
| 0.9.19 | Durable lease authority and pre-send lease validation. |
| 0.9.18 | ChatGPT Work completion compatibility. |
| 0.9.17 | Automatic same-Project conversation rollover and handoff prompts. |
| 0.9.16 | One-time queue start gate. |
| 0.9.13–0.9.15 | Configurable queue limit, current composer/turn recognition and improved diagnostics. |
| 0.9.12 baseline | Upstream sequential queue, one-time schedules, export/downloads, prompt library and generation tracking. |

## Limitations

- ChatGPT is a changing web application. UI or routing updates may require new selectors and additional validation.
- Browser suspension, background timer throttling, network failures, and unsupported Work states can delay or pause execution.
- Neither scheduling nor automatic handoff can bypass login, subscription, model availability, rate limits or message quotas.
- ZIP export and direct downloads cannot guarantee access to old, revoked or expired attachments. Security restrictions may prevent some downloads that ChatGPT’s native UI can still handle.
- The modified extension is not comprehensively tested on Firefox Android or verified as a signed permanent release.

## Credits

The current project is [hacrot3000/chatqueue](https://github.com/hacrot3000/chatqueue/). Based on the original ChatGPT Queue Sender upstream project, with the original runtime baseline and subsequent local improvements documented in [UPSTREAM_SYNC.md](UPSTREAM_SYNC.md). Upstream authorship and applicable rights remain with the respective rights holders; this README does not grant a new software license.

### Conversation export compatibility (0.9.30)
Both Markdown and ZIP now prefer the authenticated same-origin ChatGPT conversation endpoint and traverse only the active message branch. Hidden analysis, tool messages and alternate branches are excluded from the transcript. ZIP reuses the same snapshot for attachment discovery. If the internal endpoint is unavailable, incomplete, or contains unsupported visible content, export uses the updated DOM scanner and asks before saving an unverified partial transcript. File download availability still depends on ChatGPT authorization and file lifetime. No new permissions, external services or page-world credential bridges. Live Firefox verification remains necessary.

### High reasoning effort
The extension selects High through ChatGPT's native reasoning menu on new idle drafts and before queued (including rollover handoff) and scheduled submissions. It verifies the current composer attribute before clicking Send, does not choose Extra High or switch models, and preserves queued messages if a recognized picker cannot be set to High. Legacy layouts without an observed reasoning picker remain compatible. No DOM attribute spoofing or internal model APIs are used.

### Conditional automatic stop

Open **Queue Manager → Auto Stop** and enable the feature for the current conversation (off by default). The exact `[CHATQUEUE:DONE]` marker must be the final standalone line of the newly completed assistant response. The queue stops future regular sends, not the active AI generation; unused messages and repeat counts (including Unlimited) remain available for manual Resume. A response without the marker follows normal queue behavior. Code blocks, quotations, and old turns are not stop signals. This is an AI-reported completion signal, not independent verification.

When a context-limit rollover generates the saved **Start new conversation messages** prompt, ChatQueue automatically appends the Vietnamese code-completion instruction shown on the Auto Stop tab. The original editable prompt is unchanged. The setting travels with the queue and is stored separately for each conversation. For a manually started chat, copy the instruction into the initial prompt. Use the visible **Enable Auto Stop / Disable Auto Stop** button. Settings may be changed while idle or while the regular queue is running under its valid conversation lease. An already staged or accepted handoff does not lock Auto Stop: toggling changes the live preference only, with no immediate message sent. The next automatic new chat receives the instruction if enabled. The actual source transfer, scope change, storage failure or unavailable lock temporarily disables the button and displays the reason. Real-world testing and manual actions do not count as unfinished coding work for this instruction.

No additional permission or external service is required. One-time scheduled sends are independent of the regular queue.

## Queue Manager redesign

The unified right-side Queue Manager contains Queue, Rollover, Automation and Tools. See [QUEUE_MANAGER_UI_PLAN.md](QUEUE_MANAGER_UI_PLAN.md) for the per-control specification, implementation progress and remaining acceptance tests.


### Recovery when ChatGPT accepts a prompt but returns no response (0.9.63)

When a confirmed queued prompt belongs to the current terminal Chat turn, the composer is idle and no native Retry or final response exists, ChatQueue observes this condition for 60 seconds before refreshing the same conversation. A second refresh requires another 180 seconds. The per-submission budget is saved under the queue lease before navigation, and the accepted receipt and repeat count are retained. If the two refreshes do not restore a response, the queue continues watching for native Retry or completion; it does not blindly resend the accepted prompt. Work mode, active generation, unsent drafts, attachment previews, dialogs, navigation, and manual Stop block refresh. This is not a global queue timeout.


### Model picker compatibility (0.9.64)

ChatQueue recognizes the new native model-picker radio list and explicitly labeled High effort options, as well as previous High menus and sliders. It does not infer High from an unlabeled model, row position, or checked radio. If the new interface does not expose High, select your preferred model in ChatGPT, then open Automation → Model selection → Use current model and confirm. This queue and its automatic continuation chats use the native selection instead of forcing High. Require High restores the default policy. Change the policy while the queue is idle and no uncertain or submitted head exists. One-time scheduled messages still require High. A preserved reasoning-selection error automatically resumes if its pre-send state remains safe and High is verified or the current-model policy is enabled. Diagnostic exports record only allowlisted model/effort labels and structural menu evidence, not arbitrary text.


In the Rollover tab, click **Copy** next to **Save** to copy the entire current Start new conversation messages editor to the clipboard, including unsaved changes. Copy does not save or modify the queue and does not append the Auto Stop instruction.


### Two-step Start message fallback (0.9.66)

When Require High is enabled and the verified empty continuation chat cannot select High, ChatQueue sends the frozen Start message with the suffix `Chỉ ghi nhận thông tin, chưa thực hiện` (record information only; do not execute yet). After a verified completed response, the queue atomically replaces that one-shot row with `hãy thực hiện` (please execute), selects and verifies High, then sends it and waits for completion. Only then does the regular queue resume. The acknowledgement does not trigger Auto Stop; the execution response and later responses can. Both phases preserve their submission receipts on reload and Retry. No ordinary prompt bypasses High. If High remains unavailable, Retry after choosing High; the execution row and remaining queue are retained. Use current model mode and Work mode retain their existing selection behavior. The acknowledgement is an instruction to the model, not a guarantee of model behavior.


### Terminal context-limit recovery (0.9.67)

A verified native maximum-length warning ends the response monitor without marking an unfinished response successful. A pending continuation journal can retry its verified clean-project route even when ChatGPT removes the Start new chat button. Idle or error-paused queues with remaining work are rechecked on the periodic tick and on tab wake, while explicit Stop, Auto Stop, future schedules, active work and unrelated drafts remain protected. The same atomic storage transaction that moves the queue records a source-side transfer receipt. A source with only an ambiguous retained attempt cannot start a duplicate continuation. The old chat reports transferred item counts rather than implying it is still waiting. Empty source queues cannot create a fresh Start message from stale journals. Older installations may not have a transfer receipt; a diagnostic with zero local rows is not evidence that the queue was deleted or transferred to a particular destination.


### Context limit during bootstrap execution (0.9.68)

If the accepted two-step execution prompt (`hãy thực hiện`) itself reaches the native conversation length limit, the source may authorize a fresh rollover only when the exact execution receipt belongs to that conversation, the original acknowledgement receipt is present, and ordinary unsent queue rows remain. The durable journal binds the interrupted execution ID and receipts. The old execution remains uncertain in the source; the destination receives a fresh Start message and ordinary remaining rows, not an additional copy of the old execution. Auto Stop still wins if the execution has a verified completed response with the marker. The same rules apply to periodic recovery, Retry, clean-tab fallback and reload. Unaccepted or mismatched handoffs, the record-only acknowledgement phase, and multiple handoff rows remain blocked to prevent recursive replay.


### Per-attempt response watchdog (0.9.69)

A verified accepted prompt with no assistant response and a stable idle terminal turn is retried after 60 seconds (older receipts with two exhausted refreshes are eligible after 2.5 seconds of stable verification). Native Retry remains preferred for explicit native errors. A hard 30-minute elapsed deadline applies to each accepted queue attempt, not the total queue duration, and survives reload through the original submission timestamp. If generation is still active at the deadline, a positively identified native Stop control is used before resending; Stop settlement is bounded to 20 seconds. The original prompt is retried through the existing leased durable send pipeline, including two-step rollover acknowledgement and execution, without consuming a repeat. Exact conversation/user identity, no unrelated draft and idle native controls are required. Context-limit rollover takes priority. If Stop or prompt identity cannot be verified, Work mode cannot be cancelled safely, or the browser is offline, the queue is preserved instead of sending concurrently or to another chat. A browser suspended by the OS cannot enforce a precise wall-clock deadline until it wakes. Retrying an interrupted agent may repeat side effects already performed; prompts should be idempotent.
