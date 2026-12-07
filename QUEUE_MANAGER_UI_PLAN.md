# Queue Manager redesign — implementation plan and status

Date: 2026-12-07. Target: main. First integrated release: 0.9.56. Polish slice: 0.9.57.
Approved design: a single right-side drawer, four pages, green accent, fixed header and footer. This is an implementation plan and a living handoff, not a claim that visual browser validation has completed.

## Scope and invariants
Preserve queue state and all storage keys, repeat counters including Unlimited, one-shot rollover, per-conversation leases, original prompt verification, manual recovery, scheduling, Auto Stop exact marker [CHATQUEUE:DONE], High reasoning effort, manual attachment guards, export and saved prompt workflows. No new permission. Do not invent mock status, new send actions, or a second sender. No separate export popup after manager mounts. Browser action settings (global max queue, notification preferences) and contextual composer Add/direct file downloads remain intentional shortcuts, not duplicate settings pages. Keep existing English/Chinese translations wherever retained; new interface copy is English in this slice. No actual pause distinct from existing Stop future sends is implemented: never imply stopping native ChatGPT work.

## Page and control contract

### Shared shell (UI-01)
- [x] Fixed nonmodal drawer at right (420–660px desktop, nearly full viewport narrow screen), existing theme detection, dark and light tokens, larger type, scrolling only in body, fixed header/footer.
- [x] Title/icon/version from manifest; X closes UI only; Escape closes drawer, not an active export modal. Header status derives from real state: storage error, switching, transfer, preserved recovery, condition met, error, stopped, running, scheduled, ready, idle. Count includes queue capacity and scheduled items; Auto Stop On/Off; preserved candidate state distinguished.
- [x] Queue/Rollover/Automation/Tools buttons select their one tabpanel. Arrow keys, Home/End, focus visible, reduced motion. Fade/slide CSS transition. No destructive operation on tab switch.
- [x] Footer shows real wait reason from preview bar. Resume/Retry existing continue handler (only when eligible); Stop future sends existing stop handler (not native cancel); Review recovery opens Rollover only when pending; More → Clear regular queue requires confirmation; scheduled sends unchanged.
- [x] Old header Export & Transfer becomes Queue Manager launcher (opens Tools), hidden while drawer open. Composer Add and preview Manage remain quick entry points.
- [ ] Browser validation: inspect real layout at 1280×720, 1920×1080, 390px, browser zoom 150%, light/dark, keyboard, export modal stacking and scroll. Potential overlay over composer intentionally remains until dock/push-layout validated.

### Queue (UI-02)
- [x] Summary cards: active items, remaining sends, scheduled count, preserved count from real state. Queue list: order, kind and current status, multiline editor. Start message is labeled one-shot, never Unlimited. Preserved rows read-only and full text accessible.
- [x] + Queue current input invokes guarded existing add-current; composer shortcut remains. Existing Move up/down, Copy, Delete, remaining count numeric field, minus/plus, infinity toggle all use existing handlers and restrictions. No changes to repeat semantics or engine.
- [x] Empty state explains adding input. Scheduled rows removed from Queue page and placed in Automation.
- [ ] Follow-up polish: preserve selection/scroll during actual storage changes; collapse less-used row actions into optional item menu; Add manual text / Duplicate through existing safe enqueue path if desired. Do not add inert controls.
- [ ] Firefox validation of live edit, repeat changes while running, two-tab isolation, finite/unlimited, uncertain and recoverable rows, Stop then Retry, clear regular while scheduled items remain.

### Rollover (UI-03)
- [x] Large multiline Start new conversation messages editor, Save persists same conversation settings, empty save disables continuation. Existing cancel transfer, Recover queue and Original chat use current journal and recovery guards; visibility and disabled conditions preserved.
- [x] Read-only effective prompt preview with appended Auto Stop instruction when enabled; frozen binding takes precedence for in-flight handoff. Transfer state from live marker, candidate and migration stage.
- [x] Display policy: verified handoff resumes automatically, mismatch requires review, no unconditional retry or resend. Recovery controls stay available from footer Review recovery shortcut. No unsafe toggle that disables verification.
- [ ] Last rollover history source/destination links and independent Verify again button: need durable completed-transfer metadata and distinct verification-only handler before exposing. Current UI displays live transfer state, not invented history. Unsaved indicator and character counter implemented in 0.9.57.
- [ ] Firefox validation: full-context rollover, original API proof available/unavailable, mismatch, reload, Auto Stop preference changed mid-handoff, different project or tab, preserved queue.

### Automation (UI-04)
- [x] Auto Stop enable/disable uses existing live leased preference handler; instruction textarea read-only; Copy instruction uses clipboard; status explains next new chat and exact completion marker. Existing queue resumes manually after condition met.
- [x] Queue start time uses native datetime-local and existing Schedule start, Start now, Cancel & pause; timezone uses system/Firefox clock. One-time sends list shows time, text, Sending/Scheduled status; Copy and Cancel schedule use existing handlers. Add schedule moves actual existing editor inside Automation, with Send at, Message to send, Schedule send, Cancel and X. Long-press Add routes here too. Switching conversation closes schedule editor; stale editor cannot create schedule in wrong scope.
- [ ] Test detection button (read-only simulation only), edit existing schedule with atomic reschedule support; no fake button, no cancel-then-create that loses a scheduled job.
- [ ] Browser validation: queue start, one-time creation/cancel, background firing, timezone and scope switching, live Auto Stop, marker detection.

### Tools (UI-05)
- [x] Embed the existing export action DOM, not a clone. Download full conversation Markdown, Download complete archive ZIP (Beta), Create conversation handoff summary: original trusted export click handlers and actual modal progress/cancel flow. No external service or new token handling.
- [x] Saved prompts host moved with export menu: Add, Copy, Send/queue, Manage (edit, move, remove), Import JSON, Export JSON retain existing storage and race guards. JSON relates to saved prompts, not an invented queue/conversation export format.
- [x] Export diagnostics invokes existing sanitized queue report. Existing response/attachment shortcuts remain contextual; 0.9.57 moves the live generation timer and recent-file host into Queue while the drawer is open and returns it to the launcher when closed.
- [ ] Browser validation: Markdown/ZIP success and cancel, handoff preview and enqueue, saved prompt add/edit/move/delete/send, import/export, empty state, modal interactions, ensure no duplicate old menu.

## Implementation tasks and progress
| ID | Work | Status |
|---|---|---|
| UI-01 | Drawer layout, four tabs, keyboard, summary/footer, one management launcher | Implemented; targeted checks pass |
| UI-02 | Queue cards, controls, preserved data, scheduling separation | Implemented core; polish/browser pending |
| UI-03 | Rollover settings, effective prompt, recovery controls | Implemented core; history/verify-only UI pending |
| UI-04 | Auto Stop and scheduling inside Automation | Implemented core; test detection/edit schedule pending |
| UI-05 | Embed existing export and saved prompts UI | Implemented core; browser validation pending |
| UI-06 | Full regression suite, real Firefox multi-tab and responsive verification | Pending; targeted tests only |
| UI-07 | Finish remaining mockup polish, localization and update this plan | Pending |

## Validation and next slice
Targeted execution of four tab transitions, legacy alias and invalid fallback, existing export menu mounting/idempotence, launcher visibility, schedule routing/guard, styling contract and existing action wiring: 12/12 pass. Scheduled-manager static simulation passed; content/export/test JavaScript syntax checked. No live Firefox/browser automation, full suite, package build or CI run in this environment. Verify source commit remotely before claiming delivered. Next slice UI-06: run full existing regression suite, fix UI-only regressions, then complete unchecked polish without broadening sender behavior. Update this file for each commit. Do not report complete until unchecked acceptance work is resolved.

### 0.9.57 polish checkpoint
- [x] Live queue row status refresh without editor replacement; preserved-row card layout corrected.
- [x] Frozen handoff and submitted rows cannot be edited; scope guard for input handler.
- [x] Start message unsaved/saved/preserved indicator and character count.
- [x] Single original activity host follows open drawer, including generation timer and recent files, with original download handlers intact.
- [x] Ignore stale schedule-list result after scope switch; avoid unnecessary list rebuild on identical schedule refresh.
- Targeted checks: 8/8 passed, syntax PASS. Browser and full regression tests remain pending. Remaining polish and acceptance criteria above remain open.
