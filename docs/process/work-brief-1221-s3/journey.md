# Personal Memory with web, shell and files

Journey on a fresh dev stack: PASS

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
Later test and receipt changes leave runtime code and image pins unchanged.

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

The cause was not established. `turn-runner.ts` and `thread-loads.ts` are unchanged
from reviewed revision `c38d194fd`; no native agent continuation code changed in this round.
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
