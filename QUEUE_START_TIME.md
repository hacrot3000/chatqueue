# Queue start time (0.9.16)

Queue Manager now contains a local date/time picker, Schedule start, Start now, and Cancel & pause. Open the manager by right-clicking the composer queue icon or clicking the icon with an empty composer. Set the date/time before adding messages, then use normal Add to queue. This is distinct from existing long-press one-time Scheduled Send.

The deadline is persisted with the conversation queue. Before the deadline the normal queue does not arm/send. At or after it, the queue acquires the existing conversation lease, rereads saved state and rechecks the deadline, consumes the timestamp once and persists before the first send. The remaining messages follow the ordinary completion and composer guards. Cancel & pause never starts sending; Start now removes the delay. Existing error and uncertain-submission protections are not overridden. Clearing the queue also clears the schedule. An empty scheduled queue can be filled later. Time input is local to the browser; stored value is epoch milliseconds. The editable time range is five seconds to 366 days in the future. Existing queue storage schema stays compatible.

This is a local queue gate, not a background job that opens a browser or sends when the computer is off. Keep the relevant ChatGPT tab open with Firefox running. If the tab is suspended/closed or machine asleep, it can start when that conversation resumes after the deadline; it will never intentionally send before the deadline. Manual stops and errors remain respected. No permissions/network destinations added.

Run node tests/security-smoke.cjs or bash tools/test-upstream-regressions.sh. Real Firefox validation still required for date picker, multitab races, refresh/resume and one-time consumption.
