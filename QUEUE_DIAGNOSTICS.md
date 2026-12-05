# Queue diagnostics and local Firefox installation

The updated composer compatibility patch remains intact. A generic Copy or Copy message button is only accepted inside the current assistant turn when a nearby response action group contains a feedback control. Code-copy buttons and unrecognized conversation markup do not establish completion. The existing busy, dictation, scope and lease checks are retained.

## Diagnostic report
- The queue preview shows its current blocking reason (for example conversation-turns-not-detected).
- Automatically capture a bounded structural snapshot after 15 seconds of the same ambiguous wait reason, or 120 seconds of a recognized active-work wait; also on queue/scheduled send exceptions.
- Open Manage > Export diagnostics to save a JSON file containing the previous automatic report and a fresh snapshot. The latest report is kept in extension-local storage under cqs_queue_diagnostics_v1; it is replaced rather than accumulated.
- Includes composer, buttons, completion controls, turn candidates, work indicators, state flags and up to 12 ancestors of each sampled node. Attribute names and allowlisted structural values only. No chat text, prompt text, raw HTML, full URLs, IDs, credentials, cookies, or network upload. No new permissions. The diagnostic is not a guarantee of detecting every future layout.
- The latest user console log was truncated at the first parent element, so exact new turn-wrapper selectors are not yet confirmed. Do not assume an idle composer alone means a tool has finished.

## macOS / Linux
Install Python 3, Node.js and Mozilla web-ext (npm install -g web-ext). Then:
```sh
git pull --ff-only origin main
bash tools/install-firefox.sh
```
This packages the active files into dist/chatgpt-queue-sender-<version>-local.xpi and automatically loads the unpacked build as a temporary add-on into a dedicated persistent developer profile. Sign in once in that profile. Keep the terminal open. Run the command again after closing Firefox to reinstall. Set CQS_FIREFOX_BINARY to select another Firefox binary. CQS_FIREFOX_PROFILE may be set to a dedicated existing development profile that is not running; web-ext changes profile preferences. Do not use a production profile casually. The script never disables signature checks or uploads source to a signing service. Use --build-only for packaging without launching Firefox. Release Firefox requires a valid Mozilla signature for permanent XPI installation; the original signature does not cover modified files.

## Validation
Syntax check and source review; live Firefox integration and exact new turn wrappers still require verification using the exported report.

## 0.9.33: Retry of an already-submitted repetition
The supplied 0.9.29 capture shows `awaiting-response`, 993 remaining sends, valid lease, no stop/streaming signal, and a native `in_progress` turn with no completion control. The later capture shows an active new response and 902 remaining sends; neither capture proves the earlier response was terminal. Prefer the visible final response in the same native turn over late activity fragments; still require native completion and idle safeguards. Persist a strong accepted user identity when available and use it on resumed response waits. Explicit Retry for an awaiting-response head reads the queue under its lease. While not ready, resume waiting without sending again. If ready but the old receipt cannot be positively tied to the current response, offer explicit confirmation of exactly one completed repetition; never delete the entire row or replay the submitted attempt. Live Firefox verification is required.

## 0.9.35: Native response error recovery
The eor1.json capture from 0.9.33 reports 980 remaining sends, awaiting-response, valid lease, active-work, and an in_progress turn with data-response-starting. No recognized native Stop/streaming control or completion was present; older diagnostics did not collect Retry buttons, so the network error itself is not confirmed by the file. The previous Retry detector rejected all busy evidence before checking errors, and looked only at visible button text and legacy wrappers. Native Retry now checks the current response owner, accessible label and local error evidence, matches the already-submitted prompt and live queue lease, and tolerates only the stale response-starting marker in that same owner. Real Stop, streaming, independent tool work and Work-mode approvals remain blocked. Stable error observation and bounded backoff prevent repeated clicks. No new prompt or repetition is consumed until response completion. After five attempts pause with the head preserved; explicit Retry re-arms the budget. Diagnostics include redacted Retry control structure and retry count. Live Firefox verification is needed.

## 0.9.36: High reasoning effort
User supplied native composer selector with data-selected-reasoning-effort=high. Native menu selection is verified before automated submission. Diagnostics report high/not-high/unavailable/unsupported and failure reasoning-high-unavailable. The supplied HTML contains the closed picker only, not the opened menu; menu interaction requires live Firefox verification. No new permissions.

## 0.9.39: Span-based reasoning effort selection
User reported the native picker opens but High is not selected. The previous detector required semantic menuitem roles; it now recognizes an exact High leaf span within the owned native popup, including listbox and Radix popover variants. Pointer/click events bubble from the label; duplicate/disabled labels and split Extra High are rejected. Final native High verification remains mandatory. Selection diagnostics record stage without arbitrary DOM text. The open menu markup and live Firefox behavior are still unverified.

## 0.9.40: Live reasoning menu failure capture
hhhgg.json (0.9.39) confirms high-option-not-found and two preserved pending messages. The previous diagnostic was after the popup closed. Capture bounded structural HTML before opening, on menu discovery, before activation, and on failure before Escape. Store the latest failed attempt in the existing local diagnostics report under signals.reasoningSelectionFailure, with candidate label, role, visibility, enabled and exact-label checks. IDs are synthetic; arbitrary text and attribute values are redacted; links, handlers, composer inputs and transcript content are excluded. Automatic failure capture also works on idle drafts. Nested semantic rows referring to the same option are deduplicated. Export diagnostics through the existing action. Open menu markup from the actual browser is still needed to confirm the root cause.

## 0.9.41: Native effort slider
nl.json captured the actual native [data-reasoning-slider=true] menuitem, [data-model-picker-power-slider], three selected-dot spans, and hidden ARIA ordinal min=0 max=2 now=0 (picker none/Instant). No High label existed. Detect that structure inside the owned popup, advance using ArrowRight on the visible row then hidden thumb, with coordinate-based dot pointer/click fallbacks only when ordinal and selected dots agree. Move one stop at a time; verify the actual picker says high, never infer High from the ordinal alone. A locked or nonresponsive slider pauses the send with queue intact. Diagnostic snapshots include slider ordinals and bounded action history. Tests model the captured DOM structure and simulated native events; actual site event handling requires Firefox verification.
