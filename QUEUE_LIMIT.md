# Configurable queue limit

The Firefox toolbar popup now has a **Maximum queue messages** number input immediately below **Notify only when the tab is inactive**. Enter an integer (1–500) and click Save or press Enter. Default: 10. This local setting applies per conversation across the extension's tabs and survives restart. It is independent of notification preferences.

Existing queues above a newly lowered limit are not truncated or paused by the setting; they can drain normally, but no additional messages can be added until there is capacity. Scheduled messages retain their existing behavior. This setting is not an OpenAI usage-limit override.

Version 0.9.13; the extension ID and permissions are unchanged. Build using `bash tools/install-firefox.sh --build-only`, then reload the temporary extension from about:debugging and refresh the ChatGPT tab. The previous macOS profiles.ini permission error does not affect build-only/manual reload.

Test: `node tests/security-smoke.cjs` includes configuration range, capacity enforcement and no truncation fixtures. Live Firefox popup and storage-event propagation still need manual verification.
