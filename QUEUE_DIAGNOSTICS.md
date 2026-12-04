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
