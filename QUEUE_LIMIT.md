# Configurable queue limit

The Firefox toolbar popup now has a **Maximum queue messages** number input immediately below **Notify only when the tab is inactive**. Enter an integer (1–500) and click Save or press Enter. Default: 10. This local setting applies per conversation across the extension's tabs and survives restart. It is independent of notification preferences.

Existing queues above a newly lowered limit are not truncated or paused by the setting; they can drain normally, but no additional messages can be added until there is capacity. Scheduled messages retain their existing behavior. This setting is not an OpenAI usage-limit override.

Version 0.9.13; the extension ID and permissions are unchanged. Build using `bash tools/install-firefox.sh --build-only`, then reload the temporary extension from about:debugging and refresh the ChatGPT tab. The previous macOS profiles.ini permission error does not affect build-only/manual reload.

Test: `node tests/security-smoke.cjs` includes configuration range, capacity enforcement and no truncation fixtures. Live Firefox popup and storage-event propagation still need manual verification.

## 0.9.34: popup persistence and rollover consistency
The queue limit remains a global extension-local setting, not a count of queue rows or repetitions. Valid input changes initiate a save immediately; the Save button remains available for retry or explicit confirmation. The popup starts blank until storage is read, verifies saves by reading them back, and observes changes made by other extension views. The versioned record `cqs_queue_limit_config_v2` and legacy numeric mirror `cqs_queue_limit_v1` are written together. Existing numeric settings are read without migration or reset. The versioned record takes precedence over a missing or stale legacy mirror. Content scripts re-read the same configuration after rollover and keep a previously read valid limit during a transient missing/invalid value. A fresh installation defaults to 10. No conversation operation writes either configuration key. If both records are permanently gone, a previous custom value cannot be reconstructed from queue length. No new permissions or extension ID change. Live Firefox verification remains required.
