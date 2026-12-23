# Tool choices from chat

Journey on a fresh dev stack: PASS

The product commit is `6397711499f02d686cfa1217f67bf94a58d6e4b4`.
The 1280 px checks passed on one fresh installation. The 390 px checks passed
on a further fresh installation of the same code. Both used secondary slot 1,
one after the other. Before each claim, the slot was free, no other non-pilot
package stack was running, and the one-minute load stayed below 6 for more than
five minutes. Both fresh startups passed.

The browser used real sign-in, two people in separate browser contexts, the
guarded local demo tool and the free stand-in model. Real-provider spending
was 0 cents. No real-provider guard was changed. This checks the product's
commands, saved events, Settings, approval wait and tool dispatch. It does not
qualify real-model judgement.

The phone checks finished in two parts on the same fresh installation. All four
choices and the admin ceiling passed first. The member's tool call then hit an
event-store deadline. After saving the failure logs and checking readiness, the
remaining member, privacy and Settings checks passed. The product code and
tool rules were unchanged between those parts. The failed attempts are
recorded below and in [the result file](results.json).

## Browser steps

| Check | 1280 px | 390 px |
| --- | --- | --- |
| See all four choices under admin Allow and personal Ask | PASS | PASS |
| Allow once runs one action and leaves personal Ask | PASS | PASS |
| Deny refuses one action and the next action asks again | PASS | PASS |
| Allow always saves an Allow event and runs the waiting action | PASS | PASS |
| The next call runs without asking | PASS | PASS |
| Settings shows Allow and can replace it with Ask | PASS | PASS |
| Block saves a Block event and refuses this and the next action | PASS | PASS |
| Settings shows the saved Block | PASS | PASS |
| Admin Ask still asks with personal Allow, without Allow always | PASS | PASS |
| Admin Block refuses with personal Allow | PASS | PASS |
| Another person keeps their own choices and can still use the tool | PASS | PASS |
| Another person cannot read or change the first person's choice | PASS | PASS |

Each width recorded four successful tool effects: Allow once, the action approved
with Allow always, its next automatic call, and the other person's call. Denied
and blocked actions added no effect. Attempts to choose another member through
the personal-choice API returned 400. Saving the second person's Ask did not
replace the first person's Block.

At 390 px, Settings also replaced Block with Ask and then saved Block again.
The saved event and the other person's unchanged choice were checked after that.
No Allow-always control appeared in Settings. Captures showed no horizontal
page overflow, and the buttons were used through the browser at both widths.

## Screenshots

| Step | 1280 px | 390 px |
| --- | --- | --- |
| All four choices | [View](four-choices-1280.png) | [View](four-choices-390.png) |
| Denied action | [View](denied-action-1280.png) | [View](denied-action-390.png) |
| Saved Allow runs the next call | [View](saved-allow-runs-1280.png) | [View](saved-allow-runs-390.png) |
| Settings shows Allow | [View](settings-allow-1280.png) | [View](settings-allow-390.png) |
| Saved Block refuses the next call | [View](saved-block-refuses-1280.png) | [View](saved-block-refuses-390.png) |
| Settings shows Block | [View](settings-block-1280.png) | [View](settings-block-390.png) |
| Admin Ask has no Allow always | [View](admin-ask-1280.png) | [View](admin-ask-390.png) |
| Admin Block refuses | [View](admin-block-1280.png) | [View](admin-block-390.png) |
| Other person keeps their own choice | [View](other-person-default-1280.png) | [View](other-person-default-390.png) |
| Other person runs the tool | [View](other-person-runs-1280.png) | [View](other-person-runs-390.png) |

The extra phone Settings checks show [Ask](settings-reset-ask-390.png) and
[Block](settings-reset-block-390.png). Email addresses were masked in captures.

## Earlier failures and recovery

The first fresh startup exposed a spending-stop job reading conversation tables
from its job database. A failing test reproduced this. The handler now takes the
content database explicitly. A fresh startup after the fix completed all 24
spending-stop jobs with no failed job or missing-table error. The counts are in
[the startup result](startup-results.json).

Two early browser attempts stopped because the setup had not finished publishing
a changed admin rule. The setup now waits for the published rule to be
acknowledged and ready in My tools.

On the desktop installation, phone attempts later hit `event_store_unavailable`
and `access_deadline_expired`. The latter stopped during budget admission.
Neither dispatched the tool. The browser runner and guarded demo fixture then
ended with signal 15. Restoring that fixture required clearing only its owned,
disconnected socket and restarting the slot's models process after its catalogue
checks had paused. A later call was still refused before an approval opened.
That phone journey failed. Its logs were saved before releasing the installation.

The further fresh phone installation passed the choices and admin ceiling, then
refused the member's call with `event_store_unavailable` during final access.
It recorded no tool effect. Host load measured after that failure was 29.20;
a concurrent TypeScript check was also observed. The task waited and checked
15 full tool-policy reads: all passed, the maximum was 190 ms, and the tool
remained published. The remaining member call then succeeded, followed by the
privacy and Settings checks. No product timeout was increased or retry added.

Raw logs remain outside the repository. They include `startup-after-fix.log`,
`third-models.log`, `fourth-models.log`, `startup-phone-fresh.log`,
`phone-final-setup-failed.log`, `models.log` and
`member-remaining-journey.log`. Screenshots from failed attempts are kept there,
along with the successful captures before the receipt was trimmed.

## Source checks

Changed backend and event security tests: PASS twice, 286 tests each.
The first run also passed 80 wider approval checks. One existing opt-in browser
case was skipped; the fresh browser checks above were run separately.
The full web suite passed all 1,721 tests. The focused web tests passed all 94
tests again. The approval capture test passed twice. The 76 budget-stop tests and
the selected gateway budget-stop case also passed twice after the database fix.

Typecheck, check:events (178 matching event types), knip, lint:changelog,
changed-file ESLint, markdownlint, README checks, whole-stream read checks and
the web build: PASS. Changed functions had no ESLint warning.

The first failing tests showed missing personal-choice information on an
approval card. Deliberately breaking the admin ceiling, held-action approval
binding and separate member streams made their tests fail. The original code
was restored before the passing checks.

An earlier full web run hit the existing long-reply test's time limit while
other checks were running. The full suite passed when run alone. No test or
product time limit was changed.

## Make it right

The change reuses the personal-choice event, save command and effective-decision
helper. Chat and Settings share one save receipt schema; the local Settings copy
was removed. A small chat helper handles saving a choice. The approval command
still controls the exact waiting action after personal Allow is saved.
The spending-stop handler receives its content database explicitly.
No dependency was added.

The shipped-code change is 195 lines: 147 added and 48 removed. Tests, documents
and screenshots are excluded. The commits record the work in order: failing
approval tests, working tool choices, a failing database test, then the database
fix. Gates and fresh browser checks followed those commits.

## Stack release

Screenshots and startup and service logs were saved outside the slot before
teardown. Only the 22 selected PNGs, this receipt and small result files are
included in the repository. The worktree is kept for review.

Stack release: PASS. Slot 1 reports free after teardown.
