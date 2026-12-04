# Queue readiness: modern ChatGPT composer

Evidence: user-provided idle composer HTML uses `data-composer-markdown`, `data-composer-surface-variant`, `data-composer-voice-start="true"` and `data-dictation-button="idle"`. It has no Send or Stop control while empty. The supplied console log has no CQS queue failure. The assistant-turn HTML was not supplied, so the precise production blocker remains unconfirmed.

Changes:
- Prefer the modern composer input and surface; retain existing fallbacks.
- Explicitly recognize idle voice/dictation controls, keep active dictation, native Stop, streaming and active work as blockers. A disabled Send button is not idle evidence.
- Recognize additional response-level completion controls and response-owned wrappers; keep the current-turn and completion gates. Never use voice-only or elapsed time as evidence of a completed response.
- Treat data-response-starting="false" as inactive.
- Log fixed readiness reason codes locally in the web console on change or every 30 seconds while waiting. No prompt, account, conversation ID or URL is logged by these diagnostics.

To diagnose after reload, filter the web console by `[CQS] queue readiness`. Examples: completion-control-missing, active-work, conversation-view-not-current, idle-control-missing, assistant-progress-not-observed. If completion-control-missing persists, capture the latest assistant turn and its native action toolbar (redact private content).

Validation: JavaScript syntax and 12 mocked readiness/root cases passed in development; live Firefox and actual ChatGPT UI behavior remain unverified.
