# Security and web compatibility — review branch

Base: main at a8ad4b363447229ca0bc030610eb6ece7fff21a3. Branch: feature/security-web-compat. Do not merge before live Firefox validation.

## Changes
- SEC-01/06: Recent Files automatically scans DOM only; ambiguous filenames are resolved at the user's download click, not through background session reads. No structured attachment/token cache in automatic refresh. Download/export still authenticate when needed.
- SEC-02: remove page-owned fetch fallback; authenticated content-script requests are same-origin and reject redirects. A 401/403 is not bypassed; use the native download where appropriate.
- SEC-03: bind background archive/download requests to a top-level ChatGPT sender, verify origin and HTTPS destinations, reject embedded credentials and non-default ports. Auth metadata and archive fetches reject redirects; authenticated direct download uses an isolated fetch and local Blob rather than passing bearer/custom identity headers to an uncontrolled download-manager redirect. Signed CDN links are downloaded without custom headers. Firefox may follow normal CDN redirects; no claim of total network isolation.
- SEC-04: queue persistence exclusively uses extension storage. On error, stop sending, retain current in-memory items, show a message to copy unsaved items before reload. Old website-local fallback entries are not silently imported or deleted.
- SEC-05/07: handoff completion is an isolated direct function call with kind only; export/handoff menu uses direct calls instead of DOM-triggered commands. Sensitive click/input entry points reject synthetic events; automated user-authorized queue/schedule execution remains internal.
- Queue protection: persist send marker before click; an interrupted or unconfirmed send is restored as uncertain and must be reviewed before manual retry.
- Compatibility: retain composer/voice and completion changes on main; add explicit data-message-role/data-author-role alternatives, retain current-response checks. Actual new markup was not fully captured in supplied console logs; do not treat idle composer alone as completion.
- No features intentionally removed, no new permissions, no external telemetry, no new network destinations. Original diagnostic collection retained.

## Validation
Run `node tests/security-smoke.cjs` (Node.js 18+). Source-level mocked checks, not live Firefox or network audit. The isolated execution environment uses a narrow fixture URL parser, not the browser URL implementation. The committed Node runner uses real WHATWG URL.

## Live test checklist
1. Existing and new conversations: queue before/during response, long tool calls, multiple tabs, normal/paused/restarted state, and uncertain send retry.
2. Export Markdown, ZIP (including selected user and generated attachments), Recent Files, direct image/file download, saved prompts and handoff; schedule send.
3. Use Manage > Export diagnostics for a stall. No raw chat text, tokens or IDs should appear in the diagnostic report.
4. Verify browser Network/extension console: authenticated calls only to confirmed ChatGPT origin, attachment downloads only expected allowed hosts.
5. Test an unavailable storage backend and restart; check unsaved queue recovery and no duplicate.

## Known trade-offs / limits
- Recent Files may show a generic name before click if DOM lacks metadata. Full metadata lookup occurs at download time.
- Removing the 401/403 page-fetch fallback and blocking redirects may make some legacy attachment endpoints fail; verify all download modes, including signed URLs, using a real Firefox profile. The native download remains available.
- Authenticated direct downloads buffer a Blob before handing it to Firefox; large files may need substantial RAM. CDN downloads retain normal streaming via Firefox.
- Ordinary browser/download manager networking is not a complete network sandbox. No runtime traffic audit was performed.
- Existing local profile and extension storage may contain prior queue/history data; no destructive migration was performed.
- The installer creates an unsigned temporary add-on in a dedicated development profile. Do not run two variants against the same profile simultaneously.
