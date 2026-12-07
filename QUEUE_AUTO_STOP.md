# Automatic stop (conversation scoped)

- Opt in in Queue Manager → Auto Stop, disabled by default. Queue tab retains the existing UI.
- The regular queue waits for confirmed completion of its own accepted prompt; only an exact final standalone [CHATQUEUE:DONE] in visible assistant prose triggers a stop. No natural-language guessing, code/quote scanning or extra AI request.
- Consume only the confirmed repetition and persist condition-met in the same lease-guarded snapshot. Preserve remaining finite/unlimited repeats and rows; no automatic resume on reload or lease recovery. Explicit Resume is required. If the context-limit banner and an independently confirmed completed marker coexist, stop takes priority over rollover.
- Start new conversation messages retains the raw text; generated rollover prompts append the fixed instruction exactly once. Copy instruction is available for a manually started chat. Rollover targets inherit the conversation setting; a conflicting occupied target is not overwritten.
- Changes use the existing lease, including during an active regular queue with a valid lease. A visible Enable Auto Stop / Disable Auto Stop button replaces the native checkbox. Staged or accepted target handoffs remain editable during active execution; toggling changes only the live preference, never an existing prompt, queue row or receipt. The next generated handoff uses the updated preference. Only an actual source transfer, recovery or unsafe scope/lease state blocks edits with a specific reason. Disabling the feature does not silently resume a stopped queue.
- One-time scheduled sends are independent. No new permissions or endpoints.
- AI completion is self-reported; the extension cannot establish whether code is actually complete. Work must expose a visible final assistant response. Real Firefox/ChatGPT verification is still required.

Run: node tests/auto-stop-simulation.mjs and node tests/security-smoke.cjs.
