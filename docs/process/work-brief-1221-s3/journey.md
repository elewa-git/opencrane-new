# Personal Memory with shell and files

Journey on a fresh dev stack: FAIL

The tested package used `055543d58841186935e42bf12fe8b866c11015dc`.
[CI](https://github.com/elewa-git/opencrane-new/actions/runs/47581001276),
[application approval](https://github.com/elewa-git/opencrane-new/actions/runs/47581031769)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/47581034828)
passed for that exact commit. Both approval artifacts were present and unexpired.
The branch was rebased onto `daf22dbce`, including the welcome-completion fix.

Onboarding now supplies the access needed for initial Memory loading. The fresh
member completed welcome, approved Aster and saved a preference. Their own assistant
loaded that fact before its first model request. The saved events contain one
prepared and one loaded Memory record, with one fact reference. They also contain
one member grant and one assistant grant for each required resource: the Memory
tool and that member's personal Memory read scope. No other grantee appears in
those grants. The computer start kept the default Memory-on mode.

The chat then showed **Reply unavailable** after 25 seconds. The computer sends
reply text and command results to the server as reports. The server still refuses
reports carrying text, command hashes or files once Memory has loaded. Its log says
`Memory-bearing report content refused`.
The [saved-report check](../../../apps/server/src/chat/reports.ts) remains in place.
This is a later failure than the earlier package's refusal before Memory loading.
Personal Memory report delivery and retained replies remain a blocking finding.

## Browser results

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Complete welcome after accepting the invitation and approving Aster | PASS | PASS |
| Save and view the preferred note label in personal Memory | PASS | PASS |
| Ask a Memory-on personal chat to use the fact, keep Aster and run Python file work | FAIL: reply unavailable | NOT RUN |
| Read the completed reply after reload | FAIL: unavailable | FAIL: the same failed chat remains unavailable |
| Open fact details while the key directory is not private | PASS: plain refusal and HTTP 503 | PASS: plain refusal and HTTP 503 |

The saved fact was “My preferred label for project note files is Juniper-742.”
The chat prompt supplied neither that label nor the assistant name. It asked Python
to write and read a note and calculate 17 times 23. No request switched Memory off.
The reply's use of the fact and name, and its shell work, could not be proved in the
browser. A second model turn at 390 px was not sent. The failed request was not repeated.

Screenshots: [approved persona](persona-approved-1280.png),
[welcome at 1280 px](welcome-complete-1280.png),
[welcome at 390 px](welcome-complete-390.png),
[saved Memory at 1280 px](memory-saved-1280.png),
[saved Memory at 390 px](memory-saved-390.png),
[failed reply](reply-1280.png),
[failed reply after reload at 1280 px](failed-reloaded-1280.png),
[failed reply after reload at 390 px](failed-reloaded-390.png),
[Activity at 1280 px](failed-activity-1280.png),
[Activity at 390 px](failed-activity-390.png),
[key refusal at 1280 px](keys-unavailable-1280.png) and
[key refusal at 390 px](keys-unavailable-390.png).
[The small result file](result.json) contains counts and verdicts only.

## Collector corrections on the same installation

Two collector mistakes were corrected after the single model request:

1. The collector closed an already open Session panel, then waited for Activity.
   The continuation checked whether the panel was open before selecting the tab.
   It inspected the existing failed chat after reload at both widths.
2. The key check expected the fact list to become unavailable. That list reads the
   database and does not open keys. The collector instead opened the existing
   fact's details, which requires the keys. With the key directory set to 0755,
   both requests returned `503`, `status: unavailable`, `reason: memory_unavailable`.
   Both screens said “Details are unavailable right now.” Permissions were restored
   to 0700 and checked before teardown.

Neither correction created another installation, saved another fact or sent another
model request. They did not cause the earlier report rejection.

## Fresh installation and cleanup

Only slot 1 was claimed. The pilot in slot 2 and its forwarder were untouched.
Before the claim, the checks recorded 329 quiet seconds below a load of six,
99 GB free, DiskPressure false and no other test package. The pilot was excluded
from the busy-slot check, as required.

The packaged flow created a new namespace and new volumes. Package preparation,
private settings, installation, ownership checks, the initial backup and warm-up
passed. The generic status command reported the separate Compose listeners as
stopped; package readiness came from the Kubernetes installer and package check.
The package used the documented `accepted-dev-box-366` host exception because this
development host has swap and crash-report settings that fail the normal check.
No host settings were changed.

The fleet marker was unset only for private provider preparation, real-provider
installation and the browser commands against that real-provider package. Static
Memory editing and the refusal checks made no model call.

Spending on this installation: **4 euro cents**, with **0 cents reserved**.
The provider setup used 1 cent; the failed personal turn added 3 cents. Earlier
installations used 3 cents, so the recorded work across these attempts totals 7 cents.

Startup and service logs were copied before teardown. Raw files remain outside
this repository, including `package-up.log`, `bootstrap.log`, `warm-up.log`,
`server-package.log`, `browser.log`, `continuation.log` and `key-details.log`.
The saved event summary was copied too. The package and claimed stack were removed
with `package-down --id 1` and `down.sh --id 1`. The owned forwarder exited,
its port was released, and slot 1 reported free afterwards.

## Checks

- PASS: failing-first commit `c505d7a05` reproduced the absent policy and initial-load
  refusal before the onboarding fix.
- PASS: 77 changed tests twice; 42 packaging tests twice after the CI corrections;
  108 original initial-load and packaged Memory regression tests.
- PASS: own-fact loading; other-member, shared-assistant and admin refusals;
  unfinished onboarding; later assistant creation; revocations; permission replay;
  policy renewal beyond five minutes; and later Block and unpublish choices.
- PASS: removing the onboarding check and exact review comparison made their access
  tests fail. Both checks were restored before the final runs.
- PASS: full typecheck, package typecheck, event catalogue, whole-stream read check,
  dependency checks, knip, changed-file ESLint, README, Markdown and changelog checks.
- PASS: public privacy and secret scans before both source pushes.
- PASS: both isolated bootstrap owner modes and the exact-source image approvals.
  CI passed its full required checks.

The first image attempt found a missing public-entry setting and a duplicate
assertion block in the bootstrap fixture. Failing-first commits `749baf68b` and
`f3e49e0f0` pinned those failures; `055543d58` corrected them before installation.
All local tests, lint, typecheck and image probes ran under `nice -n 10`.

The onboarding finding is fixed and initial loading is proved live. The complete
personal Memory chat is still FAIL. The report checks were not weakened. This PR
must remain a draft until report delivery and retained replies work on a fresh package.
