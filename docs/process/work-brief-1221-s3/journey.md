# Personal Memory with web, shell and files

Original gateway journey on a fresh dev stack: PASS

Requested reload qualification: **PASS** at 1280 and 390 px, including the saved
fact. One immediate follow-up also passed. The latest result appears
[below](#reload-refusal-check-on-6-december). Earlier failures describe older packages.

The requested gateway journey passed in a new personal chat at each width.
An extra request in the first chat failed with no saved gateway decision. That
continuation is **FAIL**, with its cause unestablished; it is described below.

6 December 2026 (UTC). One fresh slot-1 package used
`bccc182ab5000461cdc4c77ae817112df0f11cf0`.
Its [application approval](https://github.com/elewa-git/opencrane-new/actions/runs/47602130224)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/47602132625)
passed for that exact commit. All four artifacts were present and unexpired before
preparation. The computer image was rebuilt from `07c444033` and its installed
source, notices and all 400 runtime components passed their checks.

The branch includes `origin/main` at `daf22dbce`. Fetch found no newer main commit,
so no rebase was needed. The working tree was clean when the package was installed.
That earlier round changed tests and receipt details after its package was installed.
The later follow-up changes and tested package are described below.

## Browser results

The member accepted the invitation, completed welcome and approved Aster. They saved
one preference: “My preferred label for project note files is Juniper-742.”
The owner set `example.com` as the only allowed web domain. Each accepted prompt
asked the assistant to fetch that page, use the saved label, introduce itself by its
approved name, calculate 17 times 23 with Python, and publish a note. Neither prompt
supplied the label or name. Both kept the default Memory-on mode.

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Show completed welcome | PASS | PASS |
| Read the saved preference in personal Memory | PASS | PASS |
| Fetch the allowed page through the gateway and quote “Example Domain” | PASS | PASS |
| Use the saved label and introduce the assistant as Aster | PASS | PASS |
| Use Python to write and read the note and calculate 391 | PASS | PASS |
| Show completed commands in Activity | PASS | PASS |
| Publish the note through the ordinary scanned-file path | PASS | PASS |
| Keep the reply, label, Aster, page title and result after reload | PASS | PASS |
| Download the saved note in the browser after reload and check its contents | PASS | PASS |
| Keep the page within the viewport without horizontal scrolling | PASS | PASS |

The two accepted turns each have a Memory load and an allowed web decision.
Both web connections ended normally and carried bytes in both directions:
3,618 bytes sent and 13,042 received in total. Their saved destination is
`example.com:443`. Four successful commands, two replies and two uploaded files
were saved. There are no unavailable-output records.

The whole installation also includes the failed extra continuation below. Its
counts are three prepared Memory records, three loads, three fact references and
three starts with Memory on, with two completed turns and one failed turn. The
[small result file](result.json) keeps these counts separate from the two accepted
browser checks.

Screenshots: [approved persona](web-persona-approved-1280.png),
[welcome at 1280 px](web-welcome-complete-1280.png),
[welcome at 390 px](web-welcome-complete-390.png),
[Memory at 1280 px](web-memory-saved-1280.png),
[Memory at 390 px](web-memory-saved-390.png),
[reply at 1280 px](web-reply-1280.png), [reply at 390 px](web-reply-390.png),
[Activity at 1280 px](web-activity-1280.png), [Activity at 390 px](web-activity-390.png),
[reload at 1280 px](web-reloaded-1280.png), [reload at 390 px](web-reloaded-390.png),
[Files at 1280 px](web-files-1280.png), [Files at 390 px](web-files-390.png),
[download at 1280 px](web-download-1280.png) and
[download at 390 px](web-download-390.png).
Email text and credential fields were masked during capture.

## Extra request in the existing chat

FAIL: after the successful 1280 px check, the first collector sent another request
in that existing chat at 390 px. It ended with `model_error`. No model or web authorisation decision was saved for it.
It recorded no command and no model charge. The existing
note still downloaded, but the new request produced no reply. Its
[failed reply](web-continuation-failed-390.png) and
[Activity](web-continuation-failed-activity-390.png) remain recorded.

The cause was not established in that gateway round. That round left `turn-runner.ts`
and `thread-loads.ts` unchanged from `c38d194fd`. The later follow-up changes and tests
are described below.
The review already treats wider native reload qualification as non-blocking for this
slice. The complete native tool-reload probe is NOT RUN on this image. Its earlier
comparison had the same two failures on both compared images.
This receipt does not claim that native agent continuation or reload passed.

The remaining 390 px gateway check used a new personal chat on the same installation,
as in the earlier receipt. It kept every fact, persona, fetch, completion, Activity,
reload and download assertion. The successful 1280 px request was not repeated.
No fact, invitation, welcome, provider configuration or installation was repeated.

## Collector startup

The first background forwarder launcher ended before it began listening. The same
owned forwarder was started in a retained foreground session. Service logs were saved
before continuing. No model request had been sent at that point.

The browser collector then completed the 1280 px check and the extra continuation
above. A second collector ran only the remaining fresh-chat check at 390 px.
These continuations used the same namespace and volumes throughout.

## Installation, spending and cleanup

Only slot 1 was claimed. The pilot in slot 2 and its permanent forwarder were untouched.
Another task used slot 1 while source checks ran. Before this claim, slot 1 reported
free, no other test package was present, DiskPressure was false, and the one-minute
load stayed below six for over five minutes. Free space was 88 GB.

The packaged workflow used `claim.sh --id 1`, `run.sh package-prepare --id 1`, private
preparation with one values-file argument, and `run.sh package-up --id 1 --values`.
It created a new namespace and ten new volumes. Bootstrap, the initial backup,
warm-up and `run.sh package-check --id 1` passed. The generic `status.sh --id 1`
checks Compose processes; package readiness came from the Kubernetes installer and
package ownership check. No Compose stack ran alongside this package.

Installation used the documented `accepted-dev-box-366` host exception for this
box's swap and crash-report settings. No host setting changed. The fleet marker
was unset only for private provider preparation, installation, forwarding and browser
commands against the real-provider package. Source and image fixtures used stand-ins.
The existing stand-in cannot demonstrate this combined fact use and web-fetch request.

This installation recorded **9 euro cents**, with **0 cents reserved**: 1 cent for
provider verification and 8 cents for the two completed personal turns. The failed
extra continuation reached no provider call and added no model charge.

Startup records and service logs were captured before teardown, including 24 logs at
the forwarder continuation, 25 at the failed browser continuation and 25 after the
completed checks. Raw records remain outside the repository. Their names include
`package-up.log`, `browser.log`, `continuation-390.log`, `decision-summary.jsonl`,
`event-summary.json`, `computer-build.log` and `computer-licences.log`.
Both `package-down --id 1` and `down.sh --id 1` ran without a logged error.
The owned forwarder stopped, port 25106 was released and slot 1 reported free.

## Source checks

- PASS: failing-first commit `9dae26790` reproduced HTTP 403 for personal Memory
  web passes. `30ca77593` pinned the separate refusal for routine spending roots.
  The fix reads the saved assistant kind and keeps the ordinary domain, access,
  single-use connection and Activity checks. Shared and team refusals remain covered.
- PASS: 273 tests in 11 files, then 303 tests in 15 files. Both runs include all
  69 egress admission cases. Additional runner, input, report and backend checks ran.
  After sharing the web-response schema and separating test steps, all 69 egress
  cases passed twice more. Changed-file ESLint and the models typecheck also passed.
- PASS: removing the domain check or personal-assistant check makes its refusal
  test fail. The routine-root test also failed before its guard was added.
- PASS: full typecheck, final server typecheck, 179 event types, whole-stream read
  check, knip, changed-file ESLint, the separate bootstrap fixture lint, README,
  Markdown and changelog checks. Public privacy and secret scans ran before pushes.
- PASS: installed-image source checks, journal retention and replay in all five
  contexts, complete notice collection and licence review of all 400 components.
  No dependency changed.
- PASS: manual clarity check against the engineering standard. Listed guards and
  loops use braces; the requested comments explain why the choices are needed.
- The first extra catalogue run failed because the test checked the returned refusal
  before its failure event finished saving. It now checks the access hold at the same
  deadline, waits for that existing save, then checks the same refusal. No assertion
  was removed and no timeout grew. All 14 cases passed directly and in the second batch.
  A temporary deadline mutation made the access-hold assertion fail; the original
  source was restored.
- An earlier application approval stopped on a Docker Hub HTTP 502 before checking
  application code. Its rerun passed. Both final approvals above passed on `bccc182ab`.
- PASS: [source CI](https://github.com/elewa-git/opencrane-new/actions/runs/47602134924),
  including all four test shards and `ci-ok`. The
  [PR checks](https://github.com/elewa-git/opencrane-new/pull/1266/checks) show the
  checks for the pushed receipt commit.
- FAIL: receipt CI run `47606633883` reported a server cleanup error in the
  two-process OpenFGA outage test. Its access-refusal assertions passed, but one
  child server exited with code 1 and reported `server shutdown failed`.
  This receipt does not treat that run as a pass.
  All five tests passed in the local investigation; the CI cause was not established.
  No replica code, assertion or timeout changed, and that failed CI run was not retried.

All local tests, lint, typechecks and builds ran under `nice -n 10`.
Shared, group and routine Memory changes and wider native qualification remain
outside this change. The PR remains a draft.

## Follow-up comparison on 6 December

Follow-up qualification: PARTIAL. The original gateway PASS above is unchanged.

The first comparison used one fresh slot-1 package from approved commit
`bccc182ab5000461cdc4c77ae817112df0f11cf0`. It used the free provider stand-in.
Welcome and one fact were saved once on that installation.
Memory off was requested with the supported `executionMode: memory_free` field.
Saved computer starts confirm that the on cases were `restricted` and the off
cases were `memory_free`; Memory was loaded only for the on cases.

| Before the fix | Memory on | Memory off |
| --- | --- | --- |
| First plain reply and immediate follow-up at 1280 px | PASS | PASS |
| First shell command and reply at 1280 px | PASS | PASS |
| Follow-up after the shell turn and a page reload | FAIL at 1280 px | PASS at 390 px |
| Follow-up after natural suspension | NOT RUN | NOT RUN |

Screenshots: [Memory-on failure at 1280 px](followup-before-memory-on-tool-immediate-1280.png)
and [Memory-off reload at 390 px](followup-before-memory-off-after-reload-390.png).

The off reload check followed an already successful immediate follow-up. The on
failure was the second message in its shell chat.

The failed turn saved prepared Memory but no loaded Memory, reply or model decision.
The computer log records `computer.turn_failed` with `model_error`.
The server did not log the inner refusal. The saved records place this failure in
initial Memory delivery. That code returns `memory_context_unavailable` through
`releaseTurnCredentials`; this is an inference from the code and records, not an
additional error found in the logs.

The computer did not suspend after the normal idle period. All four Memory-on
computer starts, including three completed replies, lacked `computer.turn_closed`.
All five Memory-off starts had matching closures. The server still waited for
private-process exit after personal Memory work, although this PR uses the
persistent personal process. The computer watcher correctly refused suspension
while those turns remained open. This blocked both after-suspend comparisons on
that installation. It does not show a failure with Memory off.

The journal also omitted the admitted assistant kind. Later Memory-on messages
were therefore treated as earlier isolated work when selecting a saved thread.
They started a new native thread. Memory-off messages reused their thread.

Failing-first commit `f570a9676` reproduces the personal exit wait and the lost
journal identity. Fix `fd801d652` reads the saved assistant and shared session
settings before requiring private exit. It keeps assistant kind in the local
journal and removes that local field from outgoing reports. Missing assistant
records still refuse. Shared and team turns still require private exit; routine
turns keep their own ending rules. Access, spending and Memory validation checks remain in place.
Removing the isolated-process guard fails both shared and team refusal tests.
Restoring the old journal fails both follow-up thread tests, including a disk reload.

There were four collector corrections on the same first installation:

- A Compose status command prevented the forwarder from starting. The browser
  stopped before sign-in or any setup write. The forwarder was then started alone.
- After the fact was saved, the Memory panel returned HTTP 503 on resize. The
  collector continued with the remaining chat checks without repeating the write
  or welcome. A later read returned HTTP 200 with one scope.
- The shell reply displayed an unshared file card in place of the expected link
  text. The first turn had completed. The assertion was corrected and only its
  remaining follow-up ran; the first command was not repeated.

- The first teardown left this task’s slot-1 forwarder running. It blocked the
  next claim. Its process and worktree were checked before it was stopped. The
  next five-minute load check then passed. The pilot forwarder was untouched.

The stand-in made no paid provider call: **0 actual euro cents**. Its test ledger
recorded **11 cents**, with **0 reserved**. Startup and service logs were saved
before `package-down --id 1` and `down.sh --id 1` completed. The remaining forwarder was stopped as described above. Slot 1 was released;
the pilot in slot 2 and its permanent forwarder were untouched. Raw records stay
outside the repository, including `server-tool-failure.log`, `events-idle.json`,
`native-errors-first.jsonl` and `dispatcher-idle.log`.

### Other checks needed for the fix

CI caught command previews surviving acknowledgement after outgoing reports were
copied. Failing-first commit `f3f97a8a0` covers Memory on and off. Fix `ae4a5b25e`
keeps command reports shared with the journal until acknowledgement removes their
preview. Both original preview assertions remain.

The Memory delivery tests now name the personal assistant kind on current turns.
The isolated exit test names a team assistant. The replacement-turn test still
represents older isolated work. Their assertions and deadlines remain unchanged.

Those tests exposed two withdrawal defects. Personal reply text remained in the
local journal, and late native output could put it back after withdrawal. Tests
were committed first in `7195df873`, `e81e66490` and `e23fa53c0`. Disk removal now
finishes before clearance is confirmed. A failed write remains unconfirmed.
Cancelled restricted work cannot add later output. Replies already saved in the
server conversation stay saved. The existing access and no-replay assertions pass.

PASS: all ten server regressions; both full 134-test server runs; 63 computer tests
twice; and 66 tests after the final clarity changes. The positive initial Memory
follow-up test also passed alone and in its earlier full 103-test file. A temporary
change to the isolated-process guard failed the shared and team tests. Restoring
the old journal failed both thread-reuse tests, including disk reload.

PASS: full typecheck and final computer/server typechecks, changed-file ESLint,
179 event types, whole-stream reads, knip, README, Markdown and changelog checks.
Privacy and secret checks passed before every push. No dependency was added.

The final image is `sha256:ffb11cd49c73f69c10a660816aba71d543756e990c4fb1cbbfe40ac3ac8c3223`,
built from `09469457941f0bee7547b2cf7e98fff6817c018d`. Installed-source checks,
journal checks in five contexts, withdrawal checks, notice completeness and all
400 component licences passed. The reviewed licence inventory is unchanged.

The source package is `3142a78ac34006d25e6e4b8adcb898d48b143b86`.
The branch already includes `origin/main` at `daf22dbce19ea828829b9aaa58ebb1133555c408`.
Repeated fetches found no main change, so no rebase was needed or left in progress.
The PR remains a draft.

### Fresh retest on the corrected package

The new slot-1 install used `3142a78ac` and the final image above. Its
[application approval](https://github.com/elewa-git/opencrane-new/actions/runs/47623840746)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/47623842705)
passed. All four artifacts were present and unexpired before preparation.
The private values file was supplied once. The free stand-in was used throughout.
The installer logged `OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` for this
box's accepted swap and crash-reporting gaps. No host or Docker setting changed.
Bootstrap and backup warmup passed. `package-check --id 1` passed; the Compose
status command did not describe this packaged installation. The browser started
only after the slot-1 forwarder returned HTTP 200 from `/healthz`.

Welcome and the fact were saved once on this installation. The immediate
Memory-on follow-up passed at 1280 and 390 px. The matching Memory-off follow-up
passed at 390 px. Each used a shell first reply and then a greeting.

An extra Memory-on request after a page reload at 390 px still FAILED. It was the
third message after two successful replies. The matching third Memory-off message
after reload PASSED. The failed turn was `dc25f1dd-74c5-4765-a25f-def01c9fa5fa`.
Its prepared Memory was saved at 08:00:00.459 UTC. It failed with `model_error` at
08:00:06.049 UTC, before loaded Memory or any model decision. It reused the same
native thread as its first two turns, and `computer.turn_closed` was saved.
The native session files contain no provider failure for that request.

The server returned HTTP 503 from the same chat's approvals read at
08:00:05.694 UTC. OpenFGA later logged a PostgreSQL connection refusal at
08:00:18.308 UTC. PostgreSQL did not restart. These are observations, not proof
that the later connection refusal caused the earlier failed turn. The server on that package
did not log the inner Memory refusal. The lifecycle and journal fixes
therefore do not establish a complete cause or fix for this reload failure.

Natural-suspension comparisons are recorded below when they finish. No failing
request was repeated, and the installation was kept for the remaining checks.
Raw evidence stays outside the repository, including `events-immediate.json`,
`native-errors-immediate.jsonl`, `server-window-private.log` and the sanitised
service logs.

The Memory catalogue did not change during the failed reload turn. The assumption
that fixing personal turn endings and saved thread identity would solve that
reload failure was wrong: it failed with both fixes in place. Further
implementation needs the inner refusal, which the current logs do not record.
At that point, a deterministic test for the remaining refusal was **NOT RUN**.

During preparation, two same-slot claim checks returned without a claim number.
The owner record still named this worktree. A later check returned slot 1, and
the expired unused claim was reclaimed through `claim.sh --id 1` before install.
The same fresh installation was kept for every browser check and correction.

The final idle observer saved `Suspended=True` at 08:51:33 UTC. Its combined
launcher then exited with status 143 before creating the browser log. A fresh
read still showed suspension. Only the remaining 390 px request ran directly
on the same installation; welcome, the fact and earlier cases were not repeated.

| Corrected package | Memory | Width | Verdict |
| --- | --- | --- | --- |
| immediate | on | 1280 px | [PASS](followup-memory-on-immediate-1280.png) |
| immediate | on | 390 px | [PASS](followup-memory-on-immediate-390.png) |
| immediate | off | 390 px | [PASS](followup-memory-off-immediate-390.png) |
| reload | on | 390 px | [FAIL](followup-memory-on-after-shell-and-reload-390.png) |
| reload | off | 390 px | [PASS](followup-memory-off-after-reload-390.png) |
| after suspension | off | 390 px | [PASS](followup-memory-off-after-suspend-390.png) |
| after suspension | on | 1280 px | [PASS](followup-memory-on-after-suspend-1280.png) |
| after suspension | on | 390 px | [PASS](followup-memory-on-after-suspend-390.png) |

Saved records for the three test chats: 11 starts, 10 completed turns, 1 failed turn, 11 computer-turn closures, 6 Memory loads and 3 native threads. The installation saved 1 fact.

The immediate follow-ups were second messages. The after-suspend checks reused those chats and were third or fourth messages.

Each after-suspend request follows a separately observed natural suspension. No suspend command or idle-time change was used.

The stand-in returned its scripted note reply for Memory-on greetings. These checks cover turn completion and saved-thread reuse; answer quality was not tested.

This retest spent **0 actual euro cents**. Its stand-in ledger recorded **18 cents**, with **0 reserved**.

That package's follow-up qualification was **PARTIAL** because the extra Memory-on
reload request failed. Its exact inner refusal was not established. The original
gateway PASS is preserved. The later reload correction and qualification follow below.

PASS: [source CI, including ci-ok](https://github.com/elewa-git/opencrane-new/actions/runs/47623844195) on the tested product commit. The PR remains a draft.

Logs were captured before teardown. `package-down --id 1` and `down.sh --id 1`
completed. The owned forwarder stopped, port 25106 was released and slot 1
reported free. The slot-2 pilot and its permanent forwarder were untouched.

## Reload refusal check on 6 December

**PASS**: the final fresh package answers with the saved fact after a page reload
and a new browser session on the same chat, at 1280 and 390 px. One immediate
follow-up also passes. Earlier failed packages below keep their original verdicts.

The first correction reused the current command's checked read permissions.
It still checked every original access position, the current turn and the
unchanged deadline. Writes kept their full checks. A failing-first test used a
new browser session to read and continue the same chat. Slower store-position
reads reproduced preparation ending before Memory loaded. The safe reason was
`operation_timed_out`. This controlled reproduction does not establish the
unlogged reason from the earlier package.

The first fresh package used `d1d76fa5e`. Its application approval was
47636710817 and its scanner approval was 47636713372. All four artifacts were
present and unexpired. Slot 1 had been free with load below 6 for over five
minutes. Welcome and one preference were saved once.

FAIL: its first Memory-on chat message ended with `model_error` before the
model was called. It saved one Memory load with one fact reference, then the
new log reported `release` / `memory_context_unavailable`. The turn closed.
The same installation also returned “Memory is unavailable” when the extra
Memory-panel check changed to 390 px. That panel check FAILED; it was not a
selector problem. The requested chat reloads and immediate follow-up were
NOT RUN on that installation. Actual spending was 1 euro cent for provider
verification, with 0 reserved. No failed message was repeated.

Its startup and service logs were saved before teardown. Raw evidence includes
`events-after-first.json`, `spending-first-1280.json` and sanitised service logs.
Both teardown commands completed, the owned forwarder stopped and slot 1 became free. The pilot was untouched.

A second failing-first test put stored-grant reads inside final delivery and
reproduced its timeout. The correction reads those grants before starting the
final access check. Final delivery still checks the original permissions,
current access positions, turn, keys, changed Memory and expiry. No timeout
was increased and no assertion was removed. Existing race tests still change
access during the final read and require refusal. A separate regression checks
revocation before the permission tables have caught up; bypassing its original
position check makes that test fail.

Refusal logs now use fixed reason codes at preparation, load, release and
credential delivery. The final release guards distinguish missing load evidence,
changed access, expiry, changed facts, a refused consumer, an oversized frame
and a closed delivery connection. Wrapped errors retain their causes internally;
logs omit exception text, fact text, keys and tokens.

### Final fresh package

The final install used `515260f899a098fc4b6d197f4c8789d921fabb5d`. Its
[application approval](https://github.com/elewa-git/opencrane-new/actions/runs/47643840381)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/47643842532)
passed. All four artifacts were present and unexpired before preparation.
This second install followed the product correction; no harness mistake caused
an install to be repeated. All final checks below share this one fresh package.

The shared slot was claimed only after it became free and the one-minute load
stayed below 6 for 328 seconds. Preparation created a new namespace and nine
new persistent-volume claims. Their ids differ from the first install's ids.
`claim.sh --id 1`, `package-prepare --id 1`, private package preparation,
`package-up --id 1 --values <private-values-file>` and `package-check --id 1`
passed. Bootstrap, backup warm-up and final service readiness passed.
The browser waited for HTTP 200 from the owned forwarder's `/healthz`.

The member accepted the invitation, completed all survey steps, approved Aster,
completed welcome and saved the preference once. Both questions asked for the
saved label without supplying it. Each reload included a page reload, then a
new browser context and sign-in to that exact saved chat.

| Final package check | 1280 px | 390 px |
| --- | --- | --- |
| First Memory-on reply | PASS | PASS |
| Immediate follow-up in the same chat | [PASS](reload-r5-immediate-1280.png) | NOT RUN; one requested |
| Continue the same chat in a new browser session after reload | PASS | PASS |
| New reply contains the saved label | [PASS](reload-r5-fact-1280.png) | [PASS](reload-r5-fact-390.png) |
| Chat fits within the viewport | PASS | PASS |

The extra [mobile Memory-panel read](reload-r5-memory-read-390.png) also PASSED.
It showed the saved preference. The earlier panel FAIL remains in the
[first package screenshot](reload-r5-first-package-memory-failed-390.png), beside
that package's [failed chat reply](reload-r5-first-package-failed-1280.png).

Saved records show five starts with `restricted` execution mode, five completed
turns, no failed turns, five prepared Memory records, five loads with one fact
reference each, and five computer-turn closures. Each chat kept one native
thread: two threads in total. Exactly one fact was written. Six decisions were
allowed, including provider verification. No initial Memory refusal was logged.
The [small result file](reload-r5.json) keeps these counts and chat identities.

The final install spent **8 actual euro cents**, with **0 reserved**.
Together with the first failed install's 1 cent, this round spent
**9 actual euro cents**. Source fixtures spent 0 actual cents.

One log-collector attempt failed because its output directory did not exist.
Creating that directory and repeating log capture succeeded on the same install.
No welcome, fact write, chat request or installation was repeated for that error.
Startup and service logs were saved before teardown. Raw evidence stays outside
the repository, including `events-final.json`, `spending-reload-390.json`,
`package-up.log` and the sanitised service logs.

`package-down --id 1` and `down.sh --id 1` completed. The package namespace was
removed, the owned forwarder stopped, port 25106 was released and slot 1 reported
free. The live pilot and its permanent forwarder were untouched.

The free stand-in covers the source checks. Its fixed greeting cannot prove
that a model used a saved fact, so the browser qualification used the real
provider within the standing allowance. Only the real-provider package and
browser commands had `OPENCRANE_FLEET_TASK` unset. The installer logged
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` for this box's accepted
host gaps. Host and Docker settings were unchanged. Commands that needed the
private values file received it once, by path. Named secrets were supplied only by path.

The final mobile checks kept their completion, saved-fact, same-chat and
viewport assertions. No failed message was repeated on either install.

PASS: the 113 affected tests passed twice in three files (617.73 and 711.84 seconds).
The 18 focused reload and final-read checks also passed. The earlier first
correction's 110 tests passed twice before its failed package check.

PASS: full typecheck, changed-file ESLint without warnings, 179 event types,
knip, Markdown and changelog checks. Knip reports its two existing configuration
hints. Whole-stream reads remain 303 known and 5 rebuild reads. Privacy and
secret scans passed before every push. No dependency, event type or reviewed
computer-image component changed.

PASS: [product CI, including ci-ok](https://github.com/elewa-git/opencrane-new/actions/runs/47643844323)
on `515260f899a098fc4b6d197f4c8789d921fabb5d`.

Earlier fetches found `origin/main` unchanged at `daf22dbce`. A late fetch found
`a23892bf7cc716bdc7106946bcd74774864c0fcc` with the development-computer admission fix.
The rebase completed without conflicts and left no rebase in progress.
The rebased product commit is `4245f2ad492fd61abd6d14416598dde69cad2d90`.

The only changes brought in by the rebase are the development-stack admission
script and its tests, CI selection, and that change's receipt and release note.
`apps`, `libs`, `infra/package`, runtime dependencies and TypeScript settings
compare exactly with the tested package. The Memory test files are also unchanged.
The journey above remains evidence from `515260f89`; it was not repeated for this
harness-only rebase. The PR remains a draft.
