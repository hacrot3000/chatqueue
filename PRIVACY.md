# Local privacy hardening

- Do not read account email, profile identifiers or existing conversation drafts for prefilling. Keep explicit tab/container/conversation/document binding, login/error checks and optional model lock. A change of account that does not change the document or login state may no longer be detected: pause and reconfirm after switching accounts.
- On startup and backup restore, remove legacy account markers from saved targets and job snapshots; invalidate those bindings. Old external backups are not modified.
- No background polling of unrelated conversations. Manual limit checks are restricted to confirmed destinations. Retain only generic limit status and parsed reset time, not the raw notice text.
- Do not read the whole page text to verify sending or attachments. Inspect only composer attachments and user-message delivery indicators. Uncertain delivery needs manual review.
- Extension-owned pages use a restrictive CSP with connect-src 'none'. No independent fetch/XHR/WebSocket/beacon or telemetry was found in the reviewed packaged JavaScript. This CSP does not control the network activity of the ChatGPT/Claude website itself.
- Explicitly queued messages and user-selected attachments are still submitted through the confirmed chat site's normal UI; local queue, drafts entered in the extension, history and attachments remain local until sent or explicitly exported. No remote server for queue storage.
- Modified files are not an official Mozilla-signed release. Test locally as a temporary add-on before relying on it.
