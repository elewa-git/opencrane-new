# Personal OAuth refresh and reconnect

Journey on a fresh dev stack: **PASS**. Both 1280 px and 390 px passed consent,
expiry and renewal, refused refresh, Reconnect, access-only expiry, working chat
tools and catalogue replay. The focused journey ran once, with no harness retry
or reinstall. These are the builder’s own checks.

The live run used `a09c2c032`, with product code from `d40086d6d` and base
`fc96f0c39`. A later cleanup named the existing private refresh evidence and reused
one helper for the two result files. It changes no behaviour, field or check. The
19 affected tests passed twice afterwards, along with models and driver typechecks,
worker ESLint, the event catalogue, Knip and changelog. No second live journey was
needed for this naming and duplication cleanup.

The latest fetch found no new main commits. No rebase remained unfinished.

## Repairs and reproductions

- PASS: test-first commit `6214b9635` observed one held database connection when
  the provider received a refresh request. The same test now observes zero.
  Renewal reads and claims under the profile lock, releases the connection before
  calling the provider, then saves under that lock. The extra server pool is removed.
- PASS: the budget regression counts both server pools and both models pools.
  The maximum is **95 of 100 connections**. PostgreSQL reserves three, leaving
  **two ordinary connections free**. The package notes agree.
- PASS: test-first commit `8ac3b1785` showed a freshly renewed account requesting
  another renewal connection and refusing its tool call. A stronger version holds
  that connection unavailable until the real gateway replies. The pre-fix runtime
  returns **503**, despite already having generation 2, the saved replacement.
  The fixed runtime skips that lock, returns the quote and reads the replacement
  from the secret store.
- PASS: competing renewals keep the newer generation and send once. A member can
  revoke an account while the provider replies; the reply cannot restore that account.
  Recovery and the existing access, token, consent, spending and Memory checks pass.
- PASS: access-only expiry still offers Reconnect. Status reads do not send a refresh.
  The expanded guards remain, and changed README text is wrapped.

The earlier mobile trace saved the replacement before the turn. Its gateway error
preceded the later Allow decision and had a different request id. This points to a
failure while waiting for authorisation, rather than an old token being released.
The new regression reproduces that failure by holding the unnecessary renewal
connection. The old trace did not retain the native database delay, so it cannot
establish why that particular acquisition was slow. No timeout was extended and no
assertion or permission check was loosened.

The new revocation fixture first supplied an incomplete command. Its input was
corrected before the passing runs; no product check was changed to accommodate it.
The minor test-style suggestions from the earlier review remain outside this repair,
as previously instructed.

## Own source checks

| Check | Result |
| --- | --- |
| Focused OAuth, gateway, custody, capacity and unrelated-tool tests | PASS, 114 tests in 10 files twice; commands took 151.58 s and 151.10 s |
| Refresh and gateway tests after the clarity cleanup | PASS, 19 tests in four files twice; 158.80 s and 129.13 s |
| Workspace, package and dev-stack typecheck | PASS; affected models and driver checks repeated after cleanup |
| Event catalogue | PASS, 179 event types |
| Knip | PASS, two existing configuration hints |
| Changelog and changed-file ESLint | PASS for files covered by ESLint; no function warnings |
| Infrastructure driver ESLint | NOT RUN; ignored by repository configuration; typecheck and inspection PASS |
| Markdown, README and size checks | PASS |
| Whole-stream reads | PASS, 302 known reads and five rebuild reads |
| Privacy and secret scans before the source push | PASS |
| Source CI, including ci-ok | PASS on `a09c2c032` |

The source [CI run](https://github.com/elewa-git/opencrane-new/actions/runs/48657552737)
passed all four test shards and both fixture groups without a rerun. No local full
root suite ran. Local unit checks, lint, typechecks and builds used `nice -n 10`.
The owned core browser runner and its children were confirmed at nice 10 during
startup; the focused OAuth driver started with `nice -n 10`.

## Fresh installation

Slot 1 stayed free while the one-minute load remained below eight for 197 seconds.
The quiet window ended at **22:00:19 UTC on 10 December 2026**. The live pilot was
excluded from that wait and left untouched. Slot 1 was claimed with
`claim.sh --id 1`, then started with `up.sh --fresh --id 1`.

Fresh startup passed **38 checks**, including chat, uploads, access, budgets and
replay. The built-in upload checks reported one upload retry at each width and
zero preview retries, all on this install. Dedicated long-chat approvals were
**NOT RUN**; startup explicitly skips that separate qualification.

After startup, the guarded local OAuth launcher restarted the owned server and
models process with local transport. The focused browser driver used
`DEV_STACK_ID=1` and `STAGE_B_CLAIMED_ID=1`. It ran once at 1280 px, then 390 px.

| Check | 1280 px | 390 px |
| --- | --- | --- |
| Visible scopes, reload, refused start and cancelled consent | PASS | PASS |
| Consent, Connected and reload | PASS | PASS |
| Real expiry, renewal and quote in chat | PASS | PASS |
| Refused refresh, Needs your attention and Reconnect | PASS | PASS |
| New consent and working tool after Reconnect | PASS | PASS |
| Access-only consent is Connected before expiry | PASS | PASS |
| Access-only expiry offers Reconnect without trying refresh | PASS | PASS |
| New consent restores chat after access-only expiry | PASS | PASS |
| Catalogue replay and Connected afterwards | PASS | PASS |

Replay used `npm run replay -- mcp-catalogue --verify` after both OAuth paths.
Startup replay happened before these accounts existed and is recorded separately.
The focused driver and its launching shell exited **0**. There were no harness
corrections, step retries, product changes or reinstalls during this run.

## Evidence

| Evidence | 1280 px | 390 px |
| --- | --- | --- |
| Connected | [desktop](fix3/connected-1280.png) | [mobile](fix3/connected-390.png) |
| Quote after expiry | [desktop](fix3/chat-after-expiry-1280.png) | [mobile](fix3/chat-after-expiry-390.png) |
| Refused refresh and Reconnect | [desktop](fix3/needs-attention-1280.png) | [mobile](fix3/needs-attention-390.png) |
| Access-only account after expiry | [desktop](fix3/access-only-expired-1280.png) | [mobile](fix3/access-only-expired-390.png) |
| Quote after new consent | [desktop](fix3/chat-after-reconnect-1280.png) | [mobile](fix3/chat-after-reconnect-390.png) |
| Connected after replay | [desktop](fix3/replayed-connection-1280.png) | [mobile](fix3/replayed-connection-390.png) |

The [small result](fix3/results.json) records all 22 focused steps and the counts.
Email addresses are masked. The key captures were visually checked; no token or
credential is visible. The mobile replay capture shows Connected while its tool
and profile details are still loading.

## Logs and cleanup

Dispatcher connection-timeout lines: **0**. All dispatcher lines containing
“timeout”: **0**. The local provider recorded **eight code exchanges** and
**four refresh requests**. External provider spend: **0 euro cents**.

Startup and service logs were kept before teardown. Raw evidence stays outside the
repository, including `startup.log`, `oauth-journey.log`, `dispatcher.log`,
`gateway-usage.jsonl`, `provider-counts.json`, `waiting-connection-red.log` and
`down.log`. Generated core captures were also kept there; their unrelated tracked
copies were restored. Only the focused PNGs and small result are added here.

The owned launcher stopped. `down.sh --id 1` exited **0**. The final status was
**free**, with **zero remaining slot containers**. The owner stack, pilot slot 2
and its permanent forwarder were untouched. The worktree remains for review.

## Earlier result

The [previous result](fix2/results.json) on `198bd4cfc` passed the desktop path but
failed the mobile quote after renewal. Later mobile checks and OAuth replay were
not run then. The fresh run above replaces that failed qualification; the earlier
files and git history retain its evidence.
