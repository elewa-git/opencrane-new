# Personal OAuth refresh and reconnect

Journey on a fresh dev stack: **FAIL** on product source `198bd4cfc`.
The desktop path passed. Mobile consent and renewal saved generation 2, but the
chat tool did not return its quote. Later mobile checks and OAuth replay are
**NOT RUN**. These are the builder’s own checks.

## Latest repair evidence

Fetched `origin` before changing code. The branch was already up to date with
`origin/main` at `fc96f0c39`; no rebase remained unfinished.

- PASS: test-first commit `2b7ce7d5c` reproduced an unrelated database read expiring
  behind two server renewal locks. It also reproduced access-only expiry still
  returning `ready` without Reconnect, and the missing server pool count.
- PASS: `198bd4cfc` gives server renewal a separate two-connection pool and closes it
  on shutdown. The existing profile lock still protects the newest saved token.
- PASS: consent records a safe `refreshable` boolean. Expired accounts without that
  evidence offer Reconnect. The private-storage outage test still keeps the saved
  connection status while refusing expired access.
- PASS: the installation test counts three server read pools and two models pools.
  The services can use 97 of 100 connections. PostgreSQL keeps three for superusers.
- PASS: expanded the listed guards and wrapped the website README bullet.
  A behavioural failing test is not applicable to this formatting change.
- NOT RUN: the owner explicitly skipped the minor test-style suggestions.

### Source checks for this repair

| Check | Result |
| --- | --- |
| Related capacity, OAuth, selection, provider and event-security tests | PASS, 332 tests twice; 144.70 s and 161.16 s |
| Shared provider-reply parser tests | PASS, 32 tests twice; 30.95 s and 33.94 s |
| Safe local-provider control name | PASS, 15 tests twice; 125.93 s and 121.84 s |
| Workspace, package and dev-stack typecheck | PASS; final driver checked again |
| Event catalogue, Knip, changelog and changed-file ESLint | PASS; 179 event types; two existing Knip hints |
| Infrastructure driver ESLint | NOT RUN; ignored by repository configuration; typecheck and manual inspection PASS |
| Markdown, size debt, README and whole-stream-read checks | PASS; 302 recorded reads and five rebuild reads |

All tests, lint, typechecks and builds used `nice -n 10`. No full root test suite ran
locally. The slice has 580 added plus removed lines of shipped code, including the
live driver. Source checks do not make the failed live journey a pass.

After the live run, the local provider fixture and driver changed their control name
to `refreshable`. Test-first commit `67fe48ad4` showed the old provider rejecting that
name. The new name passes the unchanged `RISKY_FIELD_NAME` rule. Server and dev-stack
typechecks, ESLint and the affected fixtures passed again. Product code remains
`198bd4cfc`; the failed live journey was not repeated.

### Latest fresh installation

Slot 1 remained free while the one-minute load stayed below eight for 197 seconds.
The quiet window ended at 19:22:49 UTC on 10 December 2026. The live pilot was excluded
from that wait. Slot 1 was claimed through `claim.sh --id 1`, then started with
`up.sh --fresh --id 1`. The owner stack, pilot slot 2 and its forwarder were untouched.

| Check | Result |
| --- | --- |
| Fresh startup and built-in journey | PASS, 38 completed checks, including chat, uploads, access, budgets and replay |
| Dedicated long-chat approvals | NOT RUN; the built-in journey skips this separate qualification |
| 1280 px consent, expiry, renewal and quote in chat | PASS |
| 1280 px refused refresh, Reconnect and quote in chat | PASS |
| 1280 px access-only consent, Reconnect after expiry and working chat after new consent | PASS |
| 390 px consent and saved renewal | PASS; generation 2 saved with refresh availability |
| 390 px quote in chat after expiry | FAIL; the agent replied “The demo tool did not return a quote.” |
| 390 px refused refresh, Reconnect and access-only expiry | NOT RUN |
| OAuth catalogue replay at both widths | NOT RUN |
| Driver wrapper | PARTIAL; status 143 after the failed assertion; no child-exit file was written |
| Local provider shutdown, stack teardown and free-slot check | PASS; down exited 0; no slot-1 containers remained |

The focused journey ran once. The failed mobile step was not retried, and the stack
was not reinstalled. The built-in upload checks reported one transport retry at each
width and zero preview retries. These were on the same install. The startup replay
ran before OAuth accounts existed; it does not qualify the later OAuth replay.

The failed turn saved `connection.refreshed` before it started. It later recorded a
policy allow and a gateway `dispatch_denied` observation, without a credential-release
event. This proves renewal saved a replacement; it does not prove tool delivery.
The exact cause of the dispatch denial is unresolved. Host load rose above eight
during the run, but the evidence does not establish it as the cause. No timeout,
access check or assertion was loosened, and no additional product repair was attempted.

Startup and service logs were saved before teardown. Dispatcher connection-timeout
lines: **0**. The local provider recorded **5** code exchanges and **3** refresh
requests. Actual provider spend: **0 euro cents**. Raw evidence remains outside the
repository, including `startup.log`, `oauth-journey.log`, `failed-turn-events.json`,
`failed-conversation.json`, `dispatcher.log` and `down.log`. Raw file names are given
without private paths. The [small result](fix2/results.json) records the verdicts.

| Evidence | 1280 px | 390 px |
| --- | --- | --- |
| Connected | [desktop](fix2/connected-1280.png) | [mobile](fix2/connected-390.png) |
| Quote after expiry | [desktop](fix2/chat-after-expiry-1280.png) | [failure](fix2/failed-390.png) |
| Refused refresh and Reconnect | [desktop](fix2/needs-attention-1280.png) | NOT RUN |
| Access-only account after expiry | [desktop](fix2/access-only-expired-1280.png) | NOT RUN |
| Quote after Reconnect | [desktop](fix2/chat-after-reconnect-1280.png) | NOT RUN |

## Earlier qualification on `300779cf0`

Journey on a fresh dev stack: **PASS** on product source `300779cf0`.
Both widths passed expiry, refused refresh, Reconnect, tool use and catalogue replay.
The original shell wrapper ended with signal status 143 after writing PASS; the
same-install cleanup probe and stack teardown passed separately. The table below
keeps those outcomes distinct. These are the builder’s own checks.

## Repair evidence

Product source: `300779cf0`. Base: `fc96f0c39`. The rebase finished and kept
main’s restriction on Memory tools. These are the builder’s own checks.

### Startup response

The earlier 503 came from the server’s
`POST /api/conversations/:conversationId/messages` route during the PDF proof.
The request took 2,054 ms. The route returned an unavailable event append; the old
logs did not retain its native cause. The message writer and access checks match
main. Tool preparation follows the saved message, and no personal OAuth account
existed at that startup check. The logs do not show a provider renewal causing it.
Unconfirmed appends now log their cause without changing the reply or write checks.

A fresh comparison on `origin/main` passed all 38 startup checks, including the
PDF proof and replay. Its 21 message POSTs returned 200. One background approval
poll returned 503 after 2,156 ms; startup still passed. This was a different route,
`GET /api/conversations/:conversationId/approvals`. The original write failure was
not reproduced. The missing original native cause remains a limit of this evidence.

The first comparison checkout omitted the server’s nested dependencies. It stopped
before chat startup. An import check identified the missing `ajv` package. The
corrected checkout passed. Startup and worker logs were kept before teardown;
container logs were also kept for the corrected run. The comparison slot was released.
The normal upload checks deliberately lost one response at each width and used the
shipped Retry upload action. Those checks passed without duplicate uploads.

### Independent tool failures

The models process held one of its two database sessions for leadership. Personal
credential work could hold the other while waiting for private material or a
provider. Catalogue membership reads then reached their one-second limit. That
failure paused both watched servers and saved failed catalogue checks. Those new
checks invalidated the already prepared credential release after Reconnect. The
saved dispatch was refused before the provider request.

The old watch log did not keep its exception. A real PostgreSQL regression test
reproduced the shared-pool failure. A second test showed that an ordinary chat read
also expired while a personal profile held the spare session. The repair keeps
personal coordination in its own two-connection pool. Catalogue reads reuse the
held leadership session. One failed personal renewal omits only that server from
the offer and logs its cause. Other tools still pass their normal access checks.
The repair adds no retry and raises no timeout. It removes no token, state, membership,
silo, consent or money check. The final branch has 497 added plus removed lines of shipped
code, including the live driver; tests and documents are excluded.

### Own repair checks

- PASS: test-first commits `4d0762385` and `93857f610` failed for the reproduced
  pool and unrelated-tool failures before their fixes.
- PASS: 38 related tests twice, in 50.37 s and 59.01 s. After the broader pool
  correction, 25 affected tests passed twice, in 41.00 s and 42.34 s.
- PASS: the final catalogue assertion passed twice, in 14.27 s and 12.18 s.
  Its first fixture incorrectly expected server ids from the watch. It now checks
  the actual void results, continued access and unchanged policy revision.
- PASS: three selected chat append checks; eight local-provider launcher checks,
  repeated after the final entrypoint change.
- PASS: full workspace, package and dev-stack typechecks; server typecheck repeated
  after the final pool change. ESLint passed on every changed code file.
- PASS: event catalogue, Knip, changelog, Markdown, size debt, README checks and
  public privacy and secret scans. Whole-stream reads remain 302 plus five rebuild
  reads. Knip retains two existing configuration hints.

Tests, lint, builds and typechecks ran under `nice -n 10`. No full root test suite
ran locally. Raw logs stay outside the repository. Their names include
`personal-capacity-red.log`, `personal-capacity-green1.log`,
`personal-capacity-green2.log` and the startup and service logs.

### Fresh qualification

The quiet window ended at 17:27:04 UTC on 10 December 2026, after 200 seconds
below eight. No other spare stack was in use; the live pilot was excluded from
that wait and left untouched. Slot 1 was claimed through `claim.sh` and started
with `up.sh --fresh --id 1` on product source `300779cf0`.

| Check | Result |
| --- | --- |
| Fresh startup and core journey | PASS, 38 checks; 21 message POSTs returned 200; zero HTTP 503 responses |
| 1280 px consent, real token expiry, silent renewal and quote in chat | PASS |
| 1280 px refused refresh, Reconnect, new consent and quote in chat | PASS |
| 390 px consent, real token expiry, silent renewal and quote in chat | PASS |
| 390 px refused refresh, Reconnect, new consent and quote in chat | PASS |
| Catalogue replay and Connected at both widths | PASS |
| Original driver shell wrapper | PARTIAL; signal status 143 after all assertions and the PASS result were written |
| Browser and event-store cleanup in an isolated process on the same install | PASS, exit 0 |
| Owned launcher shutdown, teardown and free-slot check | PASS; down exited 0; no slot-1 containers remained |

The focused journey ran once. The driver completed all 16 recorded steps and wrote
[its PASS result](fix1/results.json). No product step was retried. The wrapper did
not save the child exit code before receiving its unexplained signal. The remaining
cleanup was checked once on the same install in its own process session. It closed
the same browser and event-store dependencies and exited 0. This was a cleanup-only
harness retry; there was no reinstall and no second OAuth journey. Raw details remain
in `oauth-journey.log`, `cleanup-probe.log` and `cleanup-probe-result.json`.

Startup and service logs were saved before teardown. At the end of the OAuth journey,
the dispatcher contained **0** lines matching `timeout exceeded when trying to connect`.
The OAuth models log contained **0** catalogue-watch error lines. The local provider
recorded **4** refresh requests. It and the free model spent **0 euro cents**. The
owner stack, pilot slot 2 and its forwarder were untouched. No fleet guard was bypassed.
The [small check result](fix1/checks.json) records the counts and own check verdicts.

| Evidence | 1280 px | 390 px |
| --- | --- | --- |
| Connected | [desktop](fix1/connected-1280.png) | [mobile](fix1/connected-390.png) |
| Quote after expiry | [desktop](fix1/chat-after-expiry-1280.png) | [mobile](fix1/chat-after-expiry-390.png) |
| Refused refresh and Reconnect | [desktop](fix1/needs-attention-1280.png) | [mobile](fix1/needs-attention-390.png) |
| Reviewed new consent | [desktop](fix1/reconnect-scopes-1280.png) | [mobile](fix1/reconnect-scopes-390.png) |
| Quote after Reconnect | [desktop](fix1/chat-after-reconnect-1280.png) | [mobile](fix1/chat-after-reconnect-390.png) |
| Connected after replay | [desktop](fix1/replayed-connection-1280.png) | [mobile](fix1/replayed-connection-390.png) |

## Earlier source and journeys

Journey on a fresh dev stack: **FAIL** on product source `1efa43ff3`.

Fresh-stack startup failed when the uploaded-file proof chat returned HTTP 503.
The focused 1280 px run connected, refreshed after expiry and reconnected, but
its final chat dispatch was refused. A separate 390 px check passed the complete
OAuth path and catalogue replay. That diagnostic does not replace the failed run.
The capability is not fully live-qualified. This is the builder's own evidence.

## Own source checks

Final product source: `1efa43ff3`. All tests, typechecks, lint checks and builds run under `nice -n 10`. No full root
test suite runs. The full browser suite uses two workers.

| Check | Result |
| --- | --- |
| Broader server and model tests | PASS, 56 tests |
| Changed server and provider tests | PASS, 11 tests twice (155.82 s and 109.95 s) |
| Refresh and bridge tests after the live failure | PASS, 29 tests twice (87.42 s and 84.01 s) |
| Account-status and refresh tests | PASS, 17 tests twice (132.30 s and 153.98 s); 17 pass after splitting the status calculation (147.57 s) |
| Final reconnect and refusal checks | PASS, 21 tests twice (117.77 s and 134.10 s), then 22 tests (143.00 s); the new four-callback case also passes separately (38.65 s) |
| Catalogue recovery and final reconnect checks | PASS, 24 tests twice (189.30 s and 172.80 s); 13 existing preparation checks pass, with 602 unrelated cases skipped |
| Confirmation and native-write tests | PASS; 28 final tests twice (172.67 s and 205.90 s), plus 36 security and preparation checks with 583 unrelated cases skipped |
| Browser connection tests | PASS, 10 tests |
| Full browser test suite | PASS, 1,745 tests in 101 files |
| Website build | PASS; existing Mermaid, stylesheet budget and CommonJS warnings remain |
| Full workspace, package and dev-stack typechecks | PASS again on the final source |
| Focused checks after cleanup | PASS, seven refresh tests and one selected personal-call test; 221 other MCP cases were skipped |
| Local-provider launcher tests | PASS, eight tests; both changed wiring checks also pass again |
| Event catalogue | PASS, 179 event types |
| Whole-stream reads | PASS, 303 recorded reads and five rebuild reads; no new whole-stream read |
| Changed-file ESLint | PASS, no warnings in checked code; infrastructure follows its existing exclusion |
| Size-debt check | PASS |
| Knip | PASS, two existing configuration hints |
| Markdown and changelog | PASS after the final receipt update |
| Public privacy and secret checks | PASS on the staged source and receipt |

The first test commit, `cce0841c3`, failed because the provider had no expiry/refusal
controls and My tools had no Reconnect state. A changed-choice regression also
failed before its guard was restored. The code now skips a choice changed while
waiting for the profile lock.

Early fixture runs exposed two mistakes in the tests: a two-second token could
expire during consent on a busy box, and advancing the clock by an hour also
expired the tool catalogue. Source tests now advance time after consent and keep
the catalogue valid while checking another refresh generation. The live journey
waits for real token expiry.

The optional broad MCP module run after cleanup was stopped because it included
unrelated approval and budget cases. Its result is PARTIAL. The selected personal
credential path and refresh tests are checked separately. Existing fixture signal
handlers stopped the owned test services.

The first full browser suite used the default worker count. It was stopped after
an unrelated model-settings timing failure under load. The complete suite then
passed with two workers and unchanged timeouts and assertions.

## First live attempt

Slot 1 became free and load stayed below eight for three minutes, ending at
10:51:39 UTC on 10 December 2026. A fresh source stack passed all 38 startup and
core journey checks. The local OAuth provider and free model then started through
the existing guarded launcher.

At 1280 px, scope review, reload, cancellation and connection passed. After expiry,
chat said the demo tool returned no quote. The provider counted two refreshes.
The bridge logged one failure to build the tool list. The screenshot shows the
missing-account notice and failed result: [failed chat](initial/failed-1280.png).
This attempt is FAIL. The 390 px refresh journey was NOT RUN in this attempt.

A new failing test in `bbddfc836` showed that chat sent its tool offer before a
held renewal completed. Renewal was running inside the tool list's one-second
read limit. The correction finishes provider writes between the catalogue read
and the final tool reads. Both reads retain their shared one-second limit. Access and
Stops are checked again before the turn is sent. No operation timeout was raised.
A second failing test in `bb3924f24` pins that shared read budget. All 29 bridge and refresh tests then passed twice. A closure declaration error found by typechecking was corrected; the affected typechecks passed again.

Startup and service logs were copied before teardown. Raw files remain outside
the repository as `startup.log`, `launcher.log`, `journey.log`, `stage-b-server.log`
and `models.log`, with the other service logs. The dispatcher contained **0** lines
matching `timeout exceeded when trying to connect`. The owned launcher stopped,
and `down.sh --id 1` passed. Status then reported the slot free.

## Second live attempt

A fresh slot 1 stack on `3e243a937` passed all 38 core checks. The quiet check ended
at 11:40:29 UTC after 181 seconds below eight. The 1280 px chat returned the quote
after real expiry: [quote after expiry](second/chat-after-expiry-1280.png).
Visual inspection found a false missing-key notice under that successful result.
The browser had read the expired account before renewal, and kept that notice.

The provider launcher later exited with code zero before the refusal step. The
provider request then failed with a connection refusal. The exact reason for the
launcher exit is unknown. The failure is saved in [the final screenshot](second/failed-1280.png).
This attempt is FAIL; the 390 px steps were NOT RUN. Startup and service logs were
copied before teardown. Dispatcher connection-timeout lines: **0**. Teardown passed.

Failing tests in `62ca83ee5` and `dac8e7694` pin expected expiry and read-only status.
The status reader now returns `refresh_required` only when asked for connection
status. My tools keeps the otherwise current account Connected, and chat shows no
missing-key notice. The ordinary account reader still refuses expired access.
Pending renewal and revocation still ask for Reconnect. A storage outage keeps
last-confirmed consent visible while expired credential release stays refused;
status reads do not probe private storage. Complexity and type checks prompted a
small status function and an explicit boolean. The tests pass after that split.

The next launcher runs in its own process session, with a recorded PID and checked
cleanup, instead of living inside a tool session. This changes only
how the test fixture starts. No product retry or longer timeout was added.

## Third live attempt

The quiet window ended at 12:26:58 UTC after 420 seconds below eight. The fresh
stack's core upload journey failed: initial Memory loading timed out while the
computer was replying to an uploaded image. Raw evidence is saved as
`qualification-failure.log`, `last-error.log` and the service logs. This startup
is FAIL. The OAuth code does not change that upload or Memory path.

The stack remained healthy, so the focused driver ran for diagnosis. At 1280 px,
expiry, silent renewal, refused refresh, Reconnect, consent and the final chat
quote all passed. At 390 px, expiry and silent renewal passed with no missing-key
notice. Refusal showed Reconnect. The fourth consent callback saved its new
account but returned `unknown` before saving its selection. It never showed
Connected. This is FAIL; catalogue replay was NOT RUN. The earlier callback
refusal's exact cause remains unknown.

The saved account and unchanged tool policy were valid and unexpired at that
callback's time. Fixed selection diagnostic labels were added after five failing
tests, without exposing private errors. A real HTTP test also completed four
consecutive consent callbacks; it did not reproduce this refusal. The duplicated
sixty-second renewal check is now one shared function, with the earlier behaviour
pinned by the refresh tests.

The detached local provider stayed alive throughout the focused run. Its recorded
PID was checked before it was stopped. Logs and screenshots were saved before
`down.sh --id 1`, which passed. Dispatcher connection-timeout lines: **0**.
The core failure and incomplete mobile path are retained; this attempt is not a PASS.

## Fourth live attempt

The quiet window ended at 13:18:58 UTC. A fresh stack on `ed0e4134d` passed all
38 core checks. Desktop chat returned the quote after real expiry, without a
missing-key notice. The next expiry check failed because My tools no longer
reported Connected. Provider refusal, reconnect, 390 px and replay were NOT RUN.

Two failed catalogue checks had advanced `policyRevision`. A later unchanged
check restored the same reviewed tools and their acknowledged publication. The
OAuth settings still named that publication, so the old exact counter comparison
rejected the account despite its unchanged rules. There was no pending refresh.

A failing regression in `49166bc77` reproduces the loss of consent after recovery.
The new shared `oauthPolicyCurrent` guard uses the existing review check. Personal
consent, selection and refresh accept the same acknowledged publication after
unchanged recovery. Old approvals remain invalid. A real tool-policy edit still
refuses the old settings; the separate negative test passes. Company preparation
keeps its exact revision comparison.

Logs and screenshots were copied before stopping the recorded, owned fixture PID
and running `down.sh --id 1`. Teardown passed. Dispatcher connection-timeout lines:
**0**. This attempt is FAIL.

## Fifth live attempt

The quiet check ended at 14:50:27 UTC after 210 seconds below eight. Slot 1 was
claimed and started fresh on `9fec5911e`. Startup is FAIL: initial Memory refused
with `operation_timed_out` before the chat Stop check could see streamed text.
Browser transport failures were absent. The service health checks still passed.
Startup logs and screenshots were copied before teardown.

The focused diagnostic connected at 1280 px, waited for real expiry and obtained
the chat quote with no missing-key notice. The account stayed Connected through
the next expected expiry. Refused renewal showed Needs your attention and Reconnect.
Consent then returned `unknown`, with `oauth_activation_unconfirmed` in the safe
log labels. The new profile had its start and claim but no activation. Chat events
were arriving during the write. The older error did not retain the append result,
so the exact native refusal is unknown. This focused run is FAIL. The 390 px and
replay steps were NOT RUN.

A new failing test pins the checked log position passed to the native write.
Confirmation had been starting another full access snapshot inside that write.
The correction keeps the completed snapshot, its two-second deadline and token
expiry bound. A small callback still rechecks settings and the original access
streams. Existing tests caught the need for that final settings check; all 36
focused security and preparation cases now pass. No retry or longer timeout was
added. The native condition still refuses an intervening event.

Logs and screenshots were saved before stopping the verified fixture PID and
running `down.sh --id 1`. Teardown passed and status reported free. Dispatcher
connection-timeout lines: **0**.

## Final live journey

The quiet check ended at 15:46:56 UTC on 10 December 2026, after 180 seconds below
eight. Slot 1 was claimed and started fresh on `1efa43ff3`. Startup is **FAIL**:
the uploaded-file proof chat POST returned 503 instead of 200. Its exact cause is
not identified. Startup logs, failure details and screenshots were saved before
teardown. The services were healthy, so the guarded local provider and free model
were started for the focused check.

| Step at 1280 px | Result |
| --- | --- |
| Refused malformed start, reviewed scopes, reloaded, cancelled and then allowed consent | PASS |
| Connected and reloaded My tools | PASS |
| Waited for real access-token expiry and obtained the quote in chat | PASS |
| Kept Connected during expected replacement-token expiry | PASS |
| Refused provider refresh and showed Needs your attention and Reconnect | PASS |
| Repeated consent and returned to Connected | PASS |
| Obtained the tool quote after reconnect | FAIL; the completed reply said the demo tool returned no quote |
| Continued to 390 px and catalogue replay in this run | NOT RUN; the driver stopped at the desktop failure |

The model was offered the tool and the policy decision allowed it. The dispatch
record says `not_dispatched`, with `adapter_dispatch_refused`. Failed catalogue
checks were recorded just before that refusal. Unchanged checks recovered the
catalogue shortly afterwards. The dispatch log does not identify which final guard
refused. No timeout was raised and no failed call was retried to change this verdict.
Safe event metadata is retained outside the repository as `dispatch-metadata.json`.

### Separate 390 px check

The same driver then ran at 390 px alone on this stack, with unchanged assertions
and time limits. It wrote separate evidence under `mobile-only/`. Only width
selection, output location and the diagnostic result label changed; the temporary
selector was deleted afterwards. This check is **PASS**, including:

1. Refuse a malformed start, review permissions, reload, cancel and then allow consent.
2. Show Connected, wait for real access-token expiry, and receive the quote in chat.
3. Refuse the next refresh and show Needs your attention with plain Reconnect.
4. Review permissions again, allow consent, return to Connected and receive the quote.
5. Replay the catalogue and keep the account Connected.

[The mobile result](mobile-only/results.json) records only this diagnostic.
The full fresh-stack verdict remains **FAIL**. The desktop refusal and startup 503
need investigation before merge.

## What was made clearer

The running callers reuse the existing refresh start, claim, save, profile lock
and credential store. No dependency or event type was added. A pending refresh
prevents use of the earlier access token. Recovery never resends the same refresh
token. The refresh reader uses the existing incremental stream reader.

The My tools account-status calculation is a separate small function. Consent
test steps are shared in one helper and their old copies were removed. Tool
preparation uses the existing credential settings object, so the large decision
handler keeps its earlier length. Renewal is separate from the short tool reads. The renewal timing and personal
OAuth policy comparison each have one shared function. Consent confirmation shares
one settings comparison and removes the second full access snapshot from the write.
It retains the original access check, deadline and native conditional write.
The change contains 429 added plus deleted lines of shipped code, including the live driver. Tests and documents are excluded.

## Stack and cleanup

Only secondary slot 1 was used. The live pilot in slot 2, its forwarder and the
owner stack were untouched. No fleet guard was bypassed. The local provider and
free model spent **0 euro cents**. All six attempts recorded **0** dispatcher lines matching
`timeout exceeded when trying to connect`, counted before teardown. The final
`down.sh --id 1` command ended with signal status 143 and no result text. A subsequent
status check reported free, and no slot-1 containers remained. Cleanup was verified
from those checks; the command itself is not reported as PASS.
Only safe summaries, small results and screenshots are stored in this folder.

## Saved screenshots

Earlier failures remain visible beside the final result.

### Initial attempt

| Step | Screenshot |
| --- | --- |
| cancelled 1280 | [cancelled 1280](initial/cancelled-1280.png) |
| connected 1280 | [connected 1280](initial/connected-1280.png) |
| failed 1280 | [failed 1280](initial/failed-1280.png) |
| provider 1280 | [provider 1280](initial/provider-1280.png) |
| refused start 1280 | [refused start 1280](initial/refused-start-1280.png) |
| reloaded scopes 1280 | [reloaded scopes 1280](initial/reloaded-scopes-1280.png) |
| scopes 1280 | [scopes 1280](initial/scopes-1280.png) |

### Second attempt

| Step | Screenshot |
| --- | --- |
| cancelled 1280 | [cancelled 1280](second/cancelled-1280.png) |
| chat after expiry 1280 | [chat after expiry 1280](second/chat-after-expiry-1280.png) |
| connected 1280 | [connected 1280](second/connected-1280.png) |
| failed 1280 | [failed 1280](second/failed-1280.png) |
| provider 1280 | [provider 1280](second/provider-1280.png) |
| refused start 1280 | [refused start 1280](second/refused-start-1280.png) |
| reloaded scopes 1280 | [reloaded scopes 1280](second/reloaded-scopes-1280.png) |
| scopes 1280 | [scopes 1280](second/scopes-1280.png) |

### Third attempt

| Step | Screenshot |
| --- | --- |
| cancelled 1280 | [cancelled 1280](third/cancelled-1280.png) |
| cancelled 390 | [cancelled 390](third/cancelled-390.png) |
| chat after expiry 1280 | [chat after expiry 1280](third/chat-after-expiry-1280.png) |
| chat after expiry 390 | [chat after expiry 390](third/chat-after-expiry-390.png) |
| chat after reconnect 1280 | [chat after reconnect 1280](third/chat-after-reconnect-1280.png) |
| connected 1280 | [connected 1280](third/connected-1280.png) |
| connected 390 | [connected 390](third/connected-390.png) |
| failed 390 | [failed 390](third/failed-390.png) |
| needs attention 1280 | [needs attention 1280](third/needs-attention-1280.png) |
| needs attention 390 | [needs attention 390](third/needs-attention-390.png) |
| provider 1280 | [provider 1280](third/provider-1280.png) |
| provider 390 | [provider 390](third/provider-390.png) |
| reconnect scopes 1280 | [reconnect scopes 1280](third/reconnect-scopes-1280.png) |
| reconnect scopes 390 | [reconnect scopes 390](third/reconnect-scopes-390.png) |
| reconnected 1280 | [reconnected 1280](third/reconnected-1280.png) |
| refused start 1280 | [refused start 1280](third/refused-start-1280.png) |
| refused start 390 | [refused start 390](third/refused-start-390.png) |
| reloaded scopes 1280 | [reloaded scopes 1280](third/reloaded-scopes-1280.png) |
| reloaded scopes 390 | [reloaded scopes 390](third/reloaded-scopes-390.png) |
| scopes 1280 | [scopes 1280](third/scopes-1280.png) |
| scopes 390 | [scopes 390](third/scopes-390.png) |

### Fourth attempt

| Step | Screenshot |
| --- | --- |
| cancelled 1280 | [cancelled 1280](fourth/cancelled-1280.png) |
| chat after expiry 1280 | [chat after expiry 1280](fourth/chat-after-expiry-1280.png) |
| connected 1280 | [connected 1280](fourth/connected-1280.png) |
| failed 1280 | [failed 1280](fourth/failed-1280.png) |
| provider 1280 | [provider 1280](fourth/provider-1280.png) |
| refused start 1280 | [refused start 1280](fourth/refused-start-1280.png) |
| reloaded scopes 1280 | [reloaded scopes 1280](fourth/reloaded-scopes-1280.png) |
| scopes 1280 | [scopes 1280](fourth/scopes-1280.png) |

### Fifth attempt

| Step | Screenshot |
| --- | --- |
| cancelled 1280 | [cancelled 1280](fifth/cancelled-1280.png) |
| chat after expiry 1280 | [chat after expiry 1280](fifth/chat-after-expiry-1280.png) |
| connected 1280 | [connected 1280](fifth/connected-1280.png) |
| failed 1280 | [failed 1280](fifth/failed-1280.png) |
| needs attention 1280 | [needs attention 1280](fifth/needs-attention-1280.png) |
| provider 1280 | [provider 1280](fifth/provider-1280.png) |
| reconnect scopes 1280 | [reconnect scopes 1280](fifth/reconnect-scopes-1280.png) |
| refused start 1280 | [refused start 1280](fifth/refused-start-1280.png) |
| reloaded scopes 1280 | [reloaded scopes 1280](fifth/reloaded-scopes-1280.png) |
| scopes 1280 | [scopes 1280](fifth/scopes-1280.png) |

### Final source

| Step | Screenshot |
| --- | --- |
| cancelled 1280 | [cancelled 1280](cancelled-1280.png) |
| chat after expiry 1280 | [chat after expiry 1280](chat-after-expiry-1280.png) |
| connected 1280 | [connected 1280](connected-1280.png) |
| failed 1280 | [failed 1280](failed-1280.png) |
| needs attention 1280 | [needs attention 1280](needs-attention-1280.png) |
| provider 1280 | [provider 1280](provider-1280.png) |
| reconnect scopes 1280 | [reconnect scopes 1280](reconnect-scopes-1280.png) |
| reconnected 1280 | [reconnected 1280](reconnected-1280.png) |
| refused start 1280 | [refused start 1280](refused-start-1280.png) |
| reloaded scopes 1280 | [reloaded scopes 1280](reloaded-scopes-1280.png) |
| scopes 1280 | [scopes 1280](scopes-1280.png) |

### Mobile-only attempt

| Step | Screenshot |
| --- | --- |
| cancelled 390 | [cancelled 390](mobile-only/cancelled-390.png) |
| chat after expiry 390 | [chat after expiry 390](mobile-only/chat-after-expiry-390.png) |
| chat after reconnect 390 | [chat after reconnect 390](mobile-only/chat-after-reconnect-390.png) |
| connected 390 | [connected 390](mobile-only/connected-390.png) |
| needs attention 390 | [needs attention 390](mobile-only/needs-attention-390.png) |
| provider 390 | [provider 390](mobile-only/provider-390.png) |
| reconnect scopes 390 | [reconnect scopes 390](mobile-only/reconnect-scopes-390.png) |
| reconnected 390 | [reconnected 390](mobile-only/reconnected-390.png) |
| refused start 390 | [refused start 390](mobile-only/refused-start-390.png) |
| reloaded scopes 390 | [reloaded scopes 390](mobile-only/reloaded-scopes-390.png) |
| replayed connection 390 | [replayed connection 390](mobile-only/replayed-connection-390.png) |
| scopes 390 | [scopes 390](mobile-only/scopes-390.png) |
