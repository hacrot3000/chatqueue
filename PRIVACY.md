# Privacy and local processing

This change preserves the original ChatQueue 1.0.1 functionality. Privacy hardening must not remove local data processing required for scheduling, delivery verification, destination validation or attachments.

## Functional data

- The account marker (visible email when available) is used locally to detect account changes and prevent sending to the wrong account. The original behavior is restored; it is stored locally with the destination and job snapshot and may be included in a user-requested JSON backup. Do not transmit it to external services.
- The confirmed tab, container, conversation URL, document token and optional model lock are used to validate the destination.
- Reading a composer draft on explicit binding, local DOM checks for message delivery and attachments, periodic usage-limit checks, original limit notices, history and local storage are retained.
- User-selected prompts and attachments are sent through the intended ChatGPT/Claude website UI as part of the user's queued job. Exporting a backup is a user-initiated local download.

## Network boundary

- No independent network calls via fetch, XMLHttpRequest, WebSocket, EventSource or sendBeacon, external analytics/telemetry or remote queue storage were identified in the reviewed packaged JavaScript, HTML and CSS.
- The extension-owned pages retain a restrictive Content Security Policy, including connect-src 'none'. This is defense in depth, not a complete network sandbox: it does not control the ChatGPT/Claude page or every browser API/content-script path.
- Do not introduce unauthorized data transmission, remote scripts, third-party telemetry, or unrelated collection. Keep feature-related local processing intact.

## Verification

The three functional JavaScript files are restored from the original imported commit 6d430e037e16aa2ef69c127e2bb5d33f5f5205d6. The manifest CSP is retained. Previously deleted local data cannot be recovered by this commit; reconfirm affected destinations if needed. Static review and JavaScript syntax checks are not a substitute for a Firefox runtime/network audit. Modified code is not a Mozilla-signed release.
