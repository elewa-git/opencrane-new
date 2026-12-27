# Model test fixtures and results

For people, read [README.md](README.md) first.
See the [Models contracts](../README.robot.md) for related topics and [test setup](../README.robot.md#run-and-test).

Run [the follow-up test](../../../../tests/integration/models/codex/test/gateway-follow-up.test.ts) with the gateway fixture and PostgreSQL.
Its [captured request](../../../../tests/fixtures/models-mcp/test/codex-0.159.2-follow-up.json) must reach the provider once.
All four malformed variants must return 403 and leave the reservation count at one.

Start with [test dependencies](#test-dependencies) and [shared ports](#shared-test-ports).
For failures under load, check [OAuth recovery](#oauth-recovery-tests-under-load)
or [connection locks](#connection-lock-acquisition-checks).

## OAuth recovery tests under load

The [callback and company rotation tests](../../../../tests/integration/models/credential-custody/test/connection-custody.test.ts) and
[five renewal cases](../../../tools/accounts/oauth/renewal/test/refresh.test.ts) that wait for a
duplicate event ID to expire each use a fresh [NATS fixture](../../../../tests/fixtures/credentials/src/runtime.ts).
They set its duplicate window to 100 ms before publishing any event.
Other cases keep the shared broker and
its normal 120-second window. Test cleanup restores that shared broker and closes the
temporary one, including after a failure.

NATS 2.15.0 can wake its duplicate cleanup timer before updating the duration it reads.
Changing the window while message IDs are already recorded can therefore keep the
old timer delay. The source shows the [timer reset before the duration update](https://github.com/nats-io/nats-server/blob/v2.15.0/server/stream.go#L2776-L2781)
and the [later duration update](https://github.com/nats-io/nats-server/blob/v2.15.0/server/stream.go#L2959-L2962).
Preparing an empty broker avoids that race.

The existing 15-second poll still proves expiry by publishing the original event ID
on a separate test stream. The original connection history must stay unchanged.
Both refresh references must recover the same receipt, and claim copies and restart
must remain unable to send. The checks still require one saved start or claim, the
same private copies and no further provider requests. No deadline is extended.

## Local demo TLS fixture

`@opencrane/models-mcp-fixture/remote` accepts an optional HTTP request handler after
its existing wrong-hostname flag. A supplied handler replaces only the synthetic RPC
responder; DNS, certificate creation, TLS listener, pin mapping and cleanup stay shared.
Existing callers keep the default responder. With a handler, `calls` and `received`
are not populated; connection and pin counts remain available.
`infra/dev-stack/test/demo-remote.ts` uses this to serve the real demo routes and checks
one permitted hostname and the production TLS options before allowing the local mapping.
This is test-only support and is not imported by either production entry point.

## Private listener requests

[Listener shutdown](../../../../apps/approver/test/decision-listener.test.ts) starts the service on an available
loopback port with a local event store in memory. It leaves a budget request
unfinished after the server accepts the headers. Closing the service must
disconnect that request and allow the caller to close the service again.

[Internal route checks](../../../../tests/integration/models/decision-commands/test/decision-internal.test.ts) use the [local services](#test-dependencies)
and the real listener. Only the calls to apply computer loss and settle an effect
are replaced in the event reference test. Check actual replay separately in the
[budget actor](../../../../tests/integration/models/usage/test/actor.test.ts) and [computer loss](../../../../tests/integration/models/recovery/test/loss-backfill.test.ts) tests.
A rejected command propagates to the in-memory caller. The disposable socket returns
an empty 500 response when it can still reply, then reports the failure on close.
Close waits for all pending commands, including work that continues after a reply.
[Provider checks](../../../../tests/integration/models/providers/test/provider-routes.test.ts) compare the command sent to the gateway
with the signed body before a provider can spend money.
The [provider retry checks](../../providers/changes/test/provider-change.test.ts) compare a stored reference with
an independent digest. They reorder fields and omit the absent reservation for a free
check. The receipt must still identify the original command, actor and revision.

## Connection maintenance

The [scan fixture](../../../../tests/fixtures/credentials/src/maintenance/scan.ts)
reopens the same journal and waits for the real count reports. A call to `close()`
aborts the scan and waits for the current page to finish. Production timing applies
unless the test supplies a shorter interval.

## Decision cost fixture scheduling

`test/decision-cost.test.ts` pauses the first cold grant read until admission
returns 403. It checks one saved Deny and no reservations. After releasing the
read, it waits directly for `readDecisionGrants` with the existing two-minute
history budget. It waits for the latest requester and assistant grant receipts
through `auth.applied(eventId)` before warm-up. A regression withholds a new requester
grant receipt while model permission already exists, then applies it through the
real handler. Preparation must wait for that receipt.

`prepareDecisionWarmUp` also reads `ownership-test`, `member-alice` and
`assistant-assistant` with the same preparation deadline. These first small reads
would otherwise run inside the HTTP warm-up. A regression confirms both model
permissions are allowed, then delays only the first assistant lookup by 2,200 ms.
Preparation must finish that read before starting the HTTP call. The HTTP call
still reads current access again under its normal two-second deadline.

The fixture's token issuer has a frozen clock for credential tests. After a long
seed or history read, `issue()` can therefore issue an expired two-minute turn token.
These volume tests sign a fresh token from the real clock before each request,
keeping the normal two-minute lifetime and the same turn claims. A regression moves
the fixture clock back 121 seconds: its token must receive 403 without holding money,
and a fresh token must receive 200. One successful warm-up precedes the measured
admission. There is no admission retry loop. Successful calls must still take less
than two seconds, read no old grant rows and keep their reservations unsettled. Background dispatch
stops before the volume seed. Production defaults are unchanged.
[Own checks and the other 503 causes](../../../../docs/process/evidence/ci-flakes-3.md).

## Saved-thread native consent capture

`test/codex-native-capture.test.ts` runs only with `CODEX_CAPTURE_IMAGE` set to the
existing computer image. It starts normal disposable NATS, PostgreSQL and OpenFGA
fixtures and the pinned gateway. A Unix socket carries the container's MCP calls
to that gateway while the container uses `--network none`. Model replies stay local.
The fixture grants no production consent. It uses the existing requester decision
command to reject each Ask and checks that the upstream received no tool calls.
Both successful and failed capture output go to `capture.json` with mode 0600
inside the run's private temporary directory. The existing cleanup removes that
directory. No capture output is kept outside it. Ordinary tests check both output
paths, the permissions and removal without needing the capture image.
See [the commands and results](../../../../docs/process/p3-5-pr12capture/receipt.md).

## Test dependencies

The conversation activity, direct-mode, participation and delegation replay tests live
here because they use models. They use `@opencrane/projections-database/testing` for disposable
PostgreSQL databases. Set `PG_TEST_URL` before running them.

## Codex tool request fixtures

The MCP schema uses Codex 0.159.2's camelCase metadata keys inside `params`.
It requires `threadId` (1–200 characters) and `callId`, checked with
`isToolCallText` from the events package. The call id has 1–200 characters and
contains no Unicode control, format, surrogate, private-use or unassigned
characters. Unsafe ids are refused before they can enter a decision event.
The thread must match the signed turn. When present,
`x-codex-turn-metadata.thread_id` must match too. Unknown metadata fields are refused. Client capabilities are an object with at most 32
entries and 16,384 JSON characters. Turn metadata allows at most 32 scalar entries.
Client info and progress strings are at most 200 characters. Session and item ids
have 1–200 characters; window ids have 1–402. Turn metadata strings are at most
2,000 characters.
Argument numbers keep their original text. Duplicate keys are refused.
History catches up before the two-second access check.

`tests/fixtures/models-mcp/test/codex-0.159.2-tools-call.json` copies the saved 6 October 2026
wire capture. Its bearer presence marker was removed; it contains no credential.
`codex-0.159.2-follow-up.json` is the full follow-up body captured on the same date
from computer image `127.0.0.1:5001/opencrane/computer:p317` (image id `sha256:5cfe0d46972df36f2a2b3d2a6b09b78c10944ba8f6233b687a9501ed1dc58e1c`).
The image reported `codex-cli 0.159.2`. The saved probe was changed only to retain
each model body rather than shorten its input, then run with:

```sh
docker run --rm --network none --entrypoint sh \
  -v /tmp/p3-5-pr2-probe.mjs:/tmp/probe.mjs:ro \
  127.0.0.1:5001/opencrane/computer:p317 \
  -c 'codex --version >&2; node /tmp/probe.mjs flag never'
```

Both servers were local stubs inside this disposable container. No paid model
was called. The model-route test changes only `probe-model` to the signed model
and adds the required output cap. The fixture itself is the complete captured body.
It proves the optional function-call `namespace` (at most 200 characters) and
string or text-array function output. Extra item fields remain refused.

### Caller-supplied call ids and the computer proxy

The signed turn token identifies the thread and turn. It has no call id or tool
name claim. The decision service therefore cannot prove that a call id belongs
to a particular Codex call. Adding a tool name to a decision would still let a
forged request reuse the id with the same tool.

The backend spec, section 3.4 steps 1 and 4–5, assigns caller authentication and
forwarding to the computer proxy in PR 4. That work must prevent a shell process
from choosing another live thread or call id before the browser relies on the
`turnId` + `callId` join. It needs a test where one call is refused and a forged
Allow request in the same turn reuses its id: the forged request must not add an
Allow row to that call. Legitimate Ask retries must still keep several decision
rows for the same call. The computer image wire check now runs this refusal as UID 1001 against the real proxy.
It gets 401 before reaching the gateway and cannot read the caller file or use its
control socket. The caller check must stay in place for this join to be trusted.

The credential-free computer route keeps `_meta` unchanged. Odoo metadata handling
remains a separate decision before #53.
The session, window and nested session ids do not decide OpenCrane access here.

### Repeated tool-name headers

The MCP route uses HTTP `extAuthz`. agentgateway v1.5.0 copies only the first
value of each listed request header in that protocol. `addRequestHeaders` therefore
sets the decision request's `mcp-name` to all supplied values, joined with commas.
The existing comparison with the body then refuses duplicates, including repeated
identical names. No refused request reaches the tool server. Valid single-header
requests still keep their original body bytes and public headers.

## Restack checks after the exact-stream correction

Date: 10 October 2026. Source: `1db16002b7c711172d6eeec5420985845e88bad0`.
Replayed only the four original drain commits onto `47cd8db0` from
`work/p4-22-pr4c`. The rebase finished. Kept both the mode and drain tests,
alongside the merged role, group-participant and memory documentation.
Environment: Linux, Node 22, local worktree, disposable NATS and OpenFGA,
PostgreSQL test server at `127.0.0.1:55432`, and a recording gateway.
This is not a fresh customer install.

PASS: all three changed test files and both unchanged authority files. Also ran
`tests/integration/event-store/writes/test/history-checked.test.ts`. The first six-file batch had
65 passes and one payer-race fixture failure. Updated its trigger to wait for
the payer read after the mode read; all 13 tests in that file then passed.
All 66 distinct tests passed across these runs. The authority guards passed once.
The new race test saves switch-on immediately before the drain append, gets a
conflict and checks that only the switch-on event was saved. Running legacy calls
still settle their original charges during drain.

PASS: changed-file ESLint, root typecheck, event catalogue (101 types), Knip,
changelog, dependency direction, Markdown and offline links. Tests set
`PG_TEST_URL`; tests and source checks use `nice -n 10`.
Logs: `/tmp/p4-22-pr4d-restack-tests.log`,
`/tmp/p4-22-pr4d-restack-admission.log`,
`/tmp/p4-22-pr4d-restack-lint.log` and
`/tmp/p4-22-pr4d-restack-typecheck.log`.
NOT RUN: full root suite, another full root lint on this restacked branch,
paid calls, independent review and fresh-install migration qualification.
The base branch's full lint passed before the restack.

## Checks after the settlement correction

Date: 10 October 2026. Source: `ed645fb6cd922f5421b4a0a279f02fa9d8b31bb7`.
Replayed only this branch's seven commits from `c38546b3` onto `00da8fde`
from `work/p4-22-pr4c`. The rebase finished. Compared the old and new commit
ranges: the drain code is unchanged. Conflict resolutions keep main's approval
notes, the parent's settlement tests and this branch's drain tests.

The actor and its tests match the fixed parent. Both authority files match main
and are unchanged. Holds saved before switch-on can settle, release or expire on
the same actor. Draining still records no budget event and leaves running calls
on their original path.

Environment: Linux, Node 22.23.3, local worktree; disposable NATS and OpenFGA,
PostgreSQL at `127.0.0.1:55432` and a recording gateway. This is not a fresh install.
Tests set the documented test-only `PG_TEST_URL`, use `nice -n 10` and one worker.
The event catalogue check passes with 104 types.
PASS: one six-file batch passed all 69 tests. It ran all three changed test files,
both unchanged authority files and `tests/integration/event-store/writes/test/history-checked.test.ts`.
The 100,000-event authority guard and the switch-on settlement races passed.
PASS: root typecheck.
PASS: full root lint, Knip and changelog checks. Lint reports 15 existing warnings
and no errors. No production code changed after these checks.

Logs: `/tmp/p4-22-pr4d-settlement-restack-tests.log`,
`/tmp/p4-22-pr4d-settlement-restack-lint.log`,
`/tmp/p4-22-pr4d-settlement-restack-typecheck.log` and
`/tmp/p4-22-pr4d-settlement-restack-events.log`.

NOT RUN: full root suite, paid calls, fresh-install managed-provider qualification
and another independent review. The switch-on command and managed gateway remain
unfinished.

## Restack after the spending-limit revision fix

Date: 10 October 2026. Restacked source: `59931d5f`.
Replayed only this branch's eight commits from `00da8fde` onto `0199abaa`
from `work/p4-22-pr4c`. The rebase finished. README diagram conflicts retain
main's member-access description, the parent's spending-revision description
and this branch's draining description. Production additions and removals match
the previous drain branch at `5e99e5d5`.

The actor and its tests match the fixed parent. Both authority test files match
main and remain unchanged. The parent's narrow money verification returned LAND.
No new money behaviour is added by this restack.

Environment: Linux, Node 22.23.3, local worktree; disposable NATS and OpenFGA,
a recording gateway and PostgreSQL at `127.0.0.1:55432`. This is not a fresh install.
PASS: all three changed test files, once, 48 tests. The run sets `PG_TEST_URL`,
uses `nice -n 10` and one worker. PASS: event catalogue (105 types), changelog
and Markdown checks. The fixed parent passed full lint, typecheck, Knip and both
seven-file test runs, including the unchanged authority files.

Logs: `/tmp/fix-307c-restack-314-tests.log`,
`/tmp/fix-307c-restack-314-events.log`,
`/tmp/fix-307c-restack-314-changelog.log` and
`/tmp/fix-307c-restack-314-docs.log`.
NOT RUN on this restack: another full lint or typecheck, full root suite,
paid calls or fresh-install managed-provider qualification.
The switch-on command and managed gateway remain unfinished.

## Final MCP send checks — 11 October 2026

Runtime source: `a6e08fd1`, rebased onto `ef6e3420`. Linux, Node 22.23.3,
disposable NATS/OpenFGA, local PostgreSQL and a recording upstream; no paid calls.
PASS: clean npm ci, requested binary links, lint (warnings, no errors),
workspace typecheck, check:events (115 types), Knip and lint:changelog.
PASS: two final 21-file batches, 889 tests each, in 224.55 s and 180.74 s.
Both used the supplied PG_TEST_URL, nice -n 10 and one worker.
Failing tests were committed before their fixes. The two authority tests are unchanged.
NOT RUN: full root suite, fresh install qualification, independent review and hosted CI.
Logs: `/tmp/p3-6-pr2-tests-rebased-{1,2}.log`, `/tmp/p3-6-pr2-lint-rebased.log`,
`/tmp/p3-6-pr2-typecheck-rebased.log` and `/tmp/p3-6-pr2-red-*.log`.

## Checks for Block during final MCP access reads

Date: 11 October 2026. Runtime source: `18bb3606`, rebased onto `eb67de6e`.
Environment: Linux, Node 22.23.3, local worktree, disposable NATS and OpenFGA,
the supplied PostgreSQL test server and a recording upstream. This is not a fresh install.

FAIL before the fix, as expected: the regression in `61881db0` saved Block through
`setToolPolicy` after the MCP position read, while a member-position read waited.
The upstream received one request. PASS after the fix: the same test records zero
upstream requests and HTTP 403. The test commit precedes the fix.

PASS: the first seven-file batch passed 270 tests in 704.54 seconds. It includes both
changed files, both unchanged authority guards, decision races, gateway and memory-context
checks. The opt-in paid-provider test was skipped. PASS: both changed files passed again,
46 tests in 146.53 seconds. Both runs used the supplied `PG_TEST_URL`, `nice -n 10` and
one worker. The authority files and their limits match main.

PASS: full lint (16 warnings, no errors), workspace typecheck, event catalogue
(121 types), standalone Knip and changelog validation. No dependencies were added.
NOT RUN: full root suite, fresh-install qualification, paid calls and hosted CI.

Logs: `/tmp/p3-6-pr2-review-red.log`, `/tmp/p3-6-pr2-review-green.log`,
`/tmp/p3-6-pr2-review-tests-{1,2}.log`, `/tmp/p3-6-pr2-review-lint.log`,
`/tmp/p3-6-pr2-review-typecheck.log`, `/tmp/p3-6-pr2-review-events.log`,
`/tmp/p3-6-pr2-review-knip.log` and `/tmp/p3-6-pr2-review-changelog.log`.

## Checks for ordered MCP send admission

[Dispatch start](../../../../tests/integration/models/mcp/test/dispatch-start.test.ts) uses two private sockets with a single
issuer in one process. Only the first request may use the permit, even if it
stalls before uploading the body. A replacement issuer with the same actor
refuses both used and unused tokens. Present the unused token to the original
issuer to prove that it was still live.

The same suite saves the same start twice in JetStream.
It gives Gateway the second receipt, with and without its local recovery details.
For both hosted and remote routes the first request and its replay must return
403, send no bytes to the tool and leave only the decision and the original start.
The hosted case also cancels the second write before publication. The store
confirms it could not have saved the start, so it must leave the first call open.

Date: 11 October 2026. Runtime source: `b056dcfbd845d2041862b8704e3cf58728caea10`.
Rebased onto `d7e253aa`; the rebase finished and main is an ancestor.
Environment: Linux, Node 22, local worktree, disposable NATS and OpenFGA,
the supplied PostgreSQL test server and a recording upstream. This is not a fresh install.

FAIL before the fix, as expected: Block saved during the terminating access pass
still sent one upstream request. The regression commits `3b51b2d5` and `a0623e25`
precede implementation `81afabcd`. PASS after the fix: Block before admission
returns HTTP 403 and sends zero upstream requests. Admission before Block allows
that call and refuses the next one. Two competing calls on the same tool both succeed.
Admission records leave the approval revision and tool choices unchanged on replay.

PASS: the first targeted batch passed 1,067 tests in 26 files in 477.85 seconds.
It includes `mcp-dispatch.test.ts`, `codex-mcp.test.ts`, projection `mcp-evidence.test.ts`,
both unchanged authority guards, `decision-fence.test.ts` and all event-schema tests.
PASS: the three changed files passed again, 57 tests in 212.15 seconds.
Both runs used `nice -n 10 npx vitest run`, one worker and the supplied `PG_TEST_URL`.
Both authority test files still match main exactly.

PASS: full `npm run lint` (16 warnings, no errors), workspace `npm run typecheck`,
`npm run check:events` (123 types), standalone `npm run lint:unused` (Knip) and
`npm run lint:changelog`. All ran under `nice -n 10`.
The first lint run found two extra Markdown blank lines from the rebase; the corrected
full run passed. No production code changed after these checks. No dependency was added.
NOT RUN: full root suite, paid calls, hosted CI and fresh-install qualification.

Logs: `/tmp/p3-6-pr2-order-red-final.log`,
`/tmp/p3-6-pr2-order-boundary-red.log`, `/tmp/p3-6-pr2-rebased-green.log`,
`/tmp/p3-6-pr2-admission-tests-{1,2}.log`, `/tmp/p3-6-pr2-admission-lint-final.log`,
`/tmp/p3-6-pr2-admission-typecheck.log`, `/tmp/p3-6-pr2-admission-events.log`,
`/tmp/p3-6-pr2-admission-knip.log` and `/tmp/p3-6-pr2-admission-changelog.log`.

## Shared test ports

The nine former `freePort` copies now use `@opencrane/nats-broker-fixture`.
Each Vitest worker uses 200 ports, starting at `20000 + VITEST_POOL_ID * 200`.
Workers 0 to 24 are supported. The helper skips `EADDRINUSE` and stops after
200 attempts. This keeps ports below 25000, away from the secondary dev stacks
at 25100 and 25200 and the Linux outgoing range starting at 32768.
Separate test runs can share worker ids, so listeners are checked before use.

`observeGateway` keeps the last ten stderr lines after removing private details.
Only recognised startup and bind failures reach errors; other lines are withheld.
[The test launcher](../../../../tests/fixtures/models-gateway/test/test-gateway.ts) also checks the reviewed binary’s
`proxy::gateway` output for `started bind` with `bind="bind/<port>"` on the
new child’s stdout. Its five-second window starts at launch, alongside the
normal probes. It stops an unconfirmed child and reports a bind conflict
without forwarding raw output. Recheck this message after a binary upgrade.
[Port tests](../../../../tests/integration/models/delivery/test/ports.test.ts) occupy the readiness port with a refusing listener.
They also leave both listeners of a healthy Gateway in place and require a second
launch to fail while the first stays healthy.
The admission benchmarks pause the first grant read until the cold request is refused.
That request must return 403, record Deny and hold no money. Background event delivery
stops before loading grant history. Catch-up is joined directly, with a separate
two-minute limit, as before; no admission retry loop is used. One successful warm-up precedes
the measurement. Both calls must return 200. The measured call adds exactly one
reservation, reads no old grants and finishes within two seconds. Neither successful
hold is settled. The separate saved-Allow timeout test retains its 503 refusal and
requires the unsent hold to settle at zero without releasing an earlier hold.

## Native recovery regression checks

`native-budget.test.ts` advances both clocks by 2,100 ms after a 110-cent hold.
Recovery refuses without another hold, decision or dispatch, with and without writer
restart. A second case starts recovery at 1,700 ms and crosses the original deadline
while saving the decision; it refuses dispatch and releases the unsent hold at zero.
`native-retry-identity.test.ts` checks each excluded call fact before later validation,
pins the silo and native namespace, and tries valid competing roots and bindings.
Each competitor succeeds with a distinct call id, but cannot replace the original hold.
An older native hold without a saved expiry remains held and cannot be recovered.
A decision-history read that crosses the expiry refuses before saving a missing decision.

## Connection lock acquisition checks

Part of #576. The 100 ms acquisition budget expired while a loaded test worker
was waiting for PostgreSQL, before staging or any access check started. The
fixtures already wait for PostgreSQL readiness and create separate databases.
Lock names cannot collide across those databases.

Before the fix, both affected files ran together with `--maxWorkers=2`, pinned to
the same two CPUs as another test run. The first two runs passed all 124 tests
(96.47 s and 107.96 s). The third failed the same server test reported by CI:
`keeps the original receipt after rotate and tool grant loss without restoring selection`.
A temporary test-only wrapper printed `Database lock acquisition cancelled or expired`
after 105 ms. That run had 123 passes and one failure (115.22 s). The wrapper printed
only a fixed adapter message, elapsed time and pool counts, then was removed.

The first commit, `3b9b935b8`, adds the failing regression before the production change.
It advances only the test's monotonic clock by 150 ms when PostgreSQL delivers a
connection. With the former budget, the real adapter reports
`Database lock acquisition expired`, starting from one idle connection and no waiters.
The loaded regression run failed that test as expected while running alongside
the projection runner tests. This proves the failure can happen without
pool exhaustion or another lock holder. The retained diagnostic logs only that fixed
adapter message and pool counts. It never logs driver errors or command values.

The new budget is one second, matching the shared projection pool's connection wait.
The existing adapter still refuses late acquisition and destroys its connection.
The regression checks a 150 ms delay, refusal after 1,200 ms, sanitised database
errors and preservation of a command's own refusal. Existing staging and cleanup
tests check real lock contention. Lock waiting still precedes history loading and
the short write access check. No access rule, lock identity, retry or sleep changed.

Each repeated run starts these commands together, with `nice -n 10` and
`PG_TEST_URL` pointing to the ready disposable PostgreSQL container:

```sh
npx vitest run libs/models/main/test/connection-selection.test.ts \
  apps/server/test/connections/profiles/connection-selection-change-read.test.ts \
  tests/integration/models/accounts/test/connection-stage-lock.test.ts --maxWorkers=2
npx vitest run libs/projections/conversations/feed/test/streaming.test.ts \
  libs/projections/main/test/runner.test.ts --maxWorkers=2
```

The target command includes all 124 affected tests and four new regression cases.
The separate load command has nine tests. Results below include both commands;
time covers the pair. No run is discarded or retried. A different failure remains FAIL, even when later runs pass.

| Run | Target tests | Load tests | Seconds |
| --- | --- | --- | --- |
| 01 | PASS 128/128 | PASS 9/9 | 197.65 |
| 02 | PASS 128/128 | PASS 9/9 | 181.29 |
| 03 | PASS 128/128 | PASS 9/9 | 185.67 |
| 04 | FAIL 125/128 | PASS 9/9 | 203.24 |
| 05 | FAIL 127/128 | PASS 9/9 | 168.27 |
| 06 | FAIL 126/128 | FAIL 8/9 | 145.82 |
| 07 | FAIL 103/128 | PASS 9/9 | 87.06 |
| 08 | PASS 128/128 | PASS 9/9 | 123.62 |
| 09 | PASS 128/128 | PASS 9/9 | 95.44 |
| 10 | PASS 128/128 | PASS 9/9 | 85.13 |
| 11 | PASS 128/128 | PASS 9/9 | 105.08 |
| 12 | PASS 128/128 | PASS 9/9 | 110.35 |
| 13 | PASS 128/128 | PASS 9/9 | 78.56 |
| 14 | PASS 128/128 | PASS 9/9 | 73.38 |
| 15 | PASS 128/128 | PASS 9/9 | 95.19 |
| 16 | PASS 128/128 | PASS 9/9 | 82.78 |
| 17 | PASS 128/128 | PASS 9/9 | 59.28 |
| 18 | PASS 128/128 | PASS 9/9 | 64.91 |
| 19 | PASS 128/128 | PASS 9/9 | 82.67 |
| 20 | PASS 128/128 | PASS 9/9 | 68.94 |
| 21 | PASS 128/128 | PASS 9/9 | 64.68 |
| 22 | PASS 128/128 | PASS 9/9 | 74.73 |
| 23 | PASS 128/128 | PASS 9/9 | 116.70 |
| 24 | PASS 128/128 | PASS 9/9 | 92.68 |
| 25 | PASS 128/128 | PASS 9/9 | 76.13 |
| 26 | PASS 128/128 | PASS 9/9 | 106.07 |
| 27 | PASS 128/128 | PASS 9/9 | 72.82 |
| 28 | PASS 128/128 | PASS 9/9 | 76.62 |
| 29 | PASS 128/128 | PASS 9/9 | 78.50 |
| 30 | PASS 128/128 | PASS 9/9 | 76.94 |

Failure details, grouped by the reported error:

- Run 04, target, 3 test(s): `TimeoutError: timeout`.
- Run 05, target, 1 test(s): `AssertionError: expected 503 to be 200 // Object.is equality`.
- Run 06, target, 1 test(s): `TimeoutError: timeout`.
- Run 06, target, 1 test(s): `Error: expected [Function] to throw error including 'Selection conflict' but got 'timeout'`.
- Run 06, load, 1 test(s): `Error: Test timed out in 30000ms.`.
- Run 07, target, 1 test(s): `TimeoutError: timeout`.
- Run 07, target, 24 test(s): `Error: Connection server unavailable`.

Own checks:

- PASS: full `npm run lint` (28 existing warnings, no errors). Its first attempt found
  an unbound method in the new test helper; binding that method fixed it.
- PASS: full `npm run typecheck`, then the models typecheck after that test-only fix.
- PASS: `npm run check:events` (154 types), `npm run lint:unused` (knip) and
  `npm run lint:changelog`.
- PASS: 641 tests across the lock regression, bearer connections, connection custody
  and `libs/events/main/test/security-rules.test.ts`. The changed regression passed in that run
  and all 30 repeats, including after the helper binding fix.
- FAIL: the 30-run stress batch. Twenty-six pairs passed; runs 04–07 remain FAIL.
  Every run reported all 128 target/regression tests and nine load tests without skips.
  All four lock regression cases passed in every run. No unexpected
  `Connection coordination unavailable` failure occurred after the production fix.
- NOT RUN: the full root test suite and a fresh-install live journey.

The other failures above remain unresolved. Runs 04 and 06 hit NATS read timeouts.
Run 05 returned 503 where the slow receipt test expected 200; its cause is not proved.
Run 06 also exceeded the PGlite test's 30-second limit. In run 07, a NATS timeout was
followed by 24 `Connection server unavailable` failures. This draft is not source ready.

## Release audit confirmation (P3-8 PR 5a; Part of #49)

`confirmCredentialRelease` is internal and has no route or public package export.
This is the audit-only part of row 5. It accepts a trusted authenticated requester,
saved decision id, strict normal-call binding and trusted `prepareAccess` function.
The function must prepare current dispatch authority after saved evidence loads and
return the original short deadline plus repeatable final checks. Those checks own
requester/assistant rights, active computer/turn/thread, tool policy, approval and
budget hard stops. The [credential broker](../src/credential-broker.ts) uses this
operation to recover a receipt. For a send it claims a fresh receipt through
`confirmPreparedCredentialRelease` and checks access again before delivery.

The saved decision must include the identical `release` binding.
[Tool decisions](../../decisions/handler/src/decision.ts) supply it for approved personal calls.
Legacy decisions and release records without that binding cannot confirm.
The helper checks the owner’s assistant consent, exact selected personal profile,
generation, owner, installation,
profile/selection/policy positions, endpoint and account/scope fingerprints. Legacy
bearer profiles without checked identity evidence remain saved_unverified. Their synthetic audit tests do not qualify
account identity or make credentialed tools available. This audit-only helper does not
authorise live forwarding. Company OAuth remains later work.

History loads before the live check. Invalid input, mismatched requester or owner, and
failed history wait for the single permission decision, so removed members and callers
without the required role retain their
`MemberAccessRefused`. The same refusal survives an append failure, including a later
dependency error. Other failures return only `Release unavailable`, without a cause.
One conditional append uses the original decision
id with `:release`, on `credential-<requestId>`. Existing correlation.request links the
decision; correlation.approval preserves approval identity. An ambiguous append returns
only the fixed error. A later call with `action: recover` only reads the original record;
missing or uncertain evidence never causes another append. Exact recovery checks
current positions, access and expiry again. The receipt has only status,
eventId and sequence. It is audit evidence, never a lease or permission to send.

The audit helper reads no custody and starts no network, reaction or spending work.
The broker reads the credential from custody after the audit. Tests use NATS,
OpenFGA and PostgreSQL fixtures. The [personal dispatch test](../../../../apps/server/test/conversations/turns/tools/personal-key-dispatch.test.ts)
checks a single send and refusal on replay. The [HTTPS tests](../../../../tests/integration/models/mcp/test/mcp-personal-deadline.test.ts)
move the local clock or UTC forward during certificate verification. A late request must
leave the HTTPS peer with no HTTP headers or body. A consumed permit cannot authorise
another attempt. Disconnecting while the socket waits for its pinned address cancels
the pending send. A reply can still arrive after the handshake deadline if the request
was sent in time. Check the saved result against the request id and the exact start
event for a successful call and for a lost reply. Neither the saved decision nor the
response may contain the credential. A fresh installation still needs its own live qualification.

Dependency-error checks distinguish `Release unavailable` from `MemberAccessRefused`.
After a history outage, a new attempt checks permission again and saves one exact audit.
Append recovery stays read-only.
The [decision request checks](../../../../docs/process/evidence/p3-8-pr5a-decision-path.md)
record the repeated comparison with main and the retained access-refusal checks.
