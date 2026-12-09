# Conversation lifecycle journey

Date: 9 December 2026. Product source: `cab34e328`, rebased onto
`origin/main` at `e28d84e62`. The rebase finished before the fixes and checks.

Group-close journey on one fresh dev stack: **PASS at 1280 and 390 px**.
The normal startup journey is separately **FAIL**: its desktop PDF-answer check
reported `PDF answer timed out`. That failure was not retried or marked as passing.

## Fresh installation and cleanup

The slot/load wait began at 08:42 UTC. An initial quiet period passed, but another
task acquired the slot lock before the claim. No installation started then.
The wait continued. Slot 1 became free again, and load stayed below 8 for
197 seconds before `claim.sh --id 1` succeeded at 09:52 UTC. Slot 2 was the live
pilot and was left alone.

`up.sh --fresh --id 1` created one fresh installation. It ran the normal startup
journey itself; that journey was not run a second time. Owner bootstrap, provider
setup and website readiness passed. The later desktop PDF-answer check failed.
Startup and service logs were copied before teardown. `status.sh --id 1` showed
all services running, so the focused human-chat journey continued on this same
installation. The free stand-in was used; real-model spending was 0 euro cents.

After the focused journey, logs were copied again. `down.sh --id 1` completed and
`status.sh --id 1` reported **free** at 10:23 UTC. No other stack was changed.

## Group-close steps

The real browser account `zitadel-owner` became the installation Owner through the
existing ownership fixture. The creator was the separate member `zitadel-member`.
A third disposable member, `audit-other-member`, supplied the refusal check. Its
identity used the existing dev-stack signed-session fixture. Membership was saved
through events, with no personal computer for that extra member.

1. Created two groups through the creator's authenticated API. Each included the
   actual signed-in Owner and the ordinary member. Saved one message in each.
   **PASS**.
2. Opened the groups as Owner at 1280 and 390 px. Saved messages and Participants
   were visible. Close was absent while the creator remained active. **PASS**.
3. Removed the separate creator through the Owner's People screen. The screen
   confirmed the saved removal. **PASS**.
4. Opened each group as the ordinary member. The saved message was readable,
   `canClose` was false, and Close was absent. **PASS at both widths**.
5. Prepared a real stale close review: promoted that participant to Admin, opened
   the review, then demoted them to Member through the existing role command.
   Confirmed their current Member role before submitting. Both close attempts
   returned **403** and showed “You no longer have access”, with a plain explanation
   that private content had been cleared. Neither attempt closed the group.
   **PASS at both widths**.
6. Opened the existing close review as Owner and confirmed it. Both requests
   returned **200**. Reload showed “Closed · Read only”, the saved message and no
   composer. **PASS at both widths**.
7. Retried each close with its original id and then a different id. All four
   retries returned the original saved position. The list showed closed status
   and `canClose: false`. **PASS at both widths**.

The [small result file](fix1/result.json) records the assertions and response counts.
The server log confirms two close responses with 403 and six with 200.

## Harness corrections on the same installation

No correction below changed product code or caused a reinstall.

1. A wait incorrectly used the ownership helper against a conversation-creation
   status URL. Creation returned 200, but the unsupported status URL returned 404.
   Replaced that wait with a check that the saved group appeared in the creator's
   conversation list. Kept the already created desktop group.
2. The Owner had not completed welcome setup. A probe confirmed Owner role and
   a 200 group-history response, while the browser opened `/welcome/survey`.
   Completed the Owner's welcome, then continued without resending the saved
   desktop message.
3. The extra ordinary member also reached the welcome survey. Used its shipped
   “Skip welcome setup” action for human-chat access. Continued only the remaining
   refusal and closure steps. Kept both groups, their messages and the removal.

The redirected pages were welcome screens, not accepted access refusals. The
final refusal screenshots show the actual access notice. No blank page was accepted
as a pass.

## Browser diagnostics and private logs

Page errors and console errors were collected. The final run recorded no
JavaScript page exceptions and three network console messages: two expected 403s
from the refused close commands and one 404 during sign-in. The response observer
saved no entries; explicit browser response assertions and the captured server log
supply the two refused close responses instead. Response bodies are not claimed.

Raw files stay outside the repository. They include `startup.log`, `last-error.log`,
`failure.log`, `qualification-failure.log`, `server.log`, the other service logs,
`browser.log`, `browser-retry1.log`, `browser-retry2.log`, `browser-retry3.log`,
`owner-probe.json`, `browser-errors.json`, `denied-responses.json` and
`close-responses.json`. The private browser runners record the same-install retries.
Only this receipt, the small result file and the final PNG screenshots are committed.

## Screenshots

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Owner participates while creator is active | [Desktop](fix1/owner-participant-active-creator-1280.png) | [Phone](fix1/owner-participant-active-creator-390.png) |
| Ordinary member has no Close action | [Desktop](fix1/ordinary-no-close-1280.png) | [Phone](fix1/ordinary-no-close-390.png) |
| Ordinary member's close is refused | [Desktop](fix1/ordinary-close-refused-1280.png) | [Phone](fix1/ordinary-close-refused-390.png) |
| Owner reviews closure after removal | [Desktop](fix1/owner-close-review-1280.png) | [Phone](fix1/owner-close-review-390.png) |
| Closed history after reload | [Desktop](fix1/owner-closed-reloaded-1280.png) | [Phone](fix1/owner-closed-reloaded-390.png) |

[Creator removal confirmation](fix1/creator-removed-1280.png).
Earlier runs demonstrated [resume after reload](run5/first-chat-resumed-reloaded-1280.png)
and archive after reload at [1280 px](run5/second-chat-archived-reloaded-1280.png)
and [390 px](run5/second-chat-archived-reloaded-390.png). Their failed closure setup
is replaced by the fresh group-close evidence above.

## Guard tests and checks

The test commit came first. All 12 orphan-close tests passed with the guards intact.
Each in-memory mutation below independently made its targeted new test fail.

| Removed guard | Detecting test | Observed failure |
| --- | --- | --- |
| Active creator check in `canAdminCloseGroup` | Admin list while creator remains active | `canClose` true, expected false |
| Admin-role check in `canAdminCloseGroup` | Ordinary participant list after removal | `canClose` true, expected false |
| Earlier creator-position comparison | Creator rejoins before authority snapshot | 200, expected 403 |
| Final `fresh()` after `activeMember` | Creator rejoins after member check returns | 200, expected 409 |

| Check | Result |
| --- | --- |
| Changed tests, first run | PASS: 62 tests |
| Changed tests, second run | PASS: 62 tests |
| Typecheck | PASS |
| Event catalogue | PASS: 179 event types agree |
| Knip | PASS: two existing configuration hints |
| Changelog lint | PASS |
| Changed-file ESLint | PASS: no warnings |
| Markdownlint, including the updated receipt | PASS: 657 files, 0 issues |
| Public privacy and secret scans before source push | PASS |
| Source CI, including `ci-ok`, at `cab34e328` | PASS |
| Normal startup journey | FAIL: desktop PDF answer timed out |
| Fresh group-close journey | PASS: both widths |
| Secondary stack cleanup | PASS: slot 1 free |

Tests, typecheck and lint ran under `nice -n 10` before claiming the slot. No full
root test suite ran locally. The slice changes 100 shipped-code lines, counting
additions and deletions. No dependency, event field or access guard was weakened.

Work log: added four guard tests; proved all four mutations; expanded the requested
guards and explained membership ordering; ran the gates; completed the fresh
close journey with three recorded harness corrections; released the stack.
MINOR 4 remains skipped under the owner's instruction.
