# Tool account contracts

For people, read [README.md](README.md) first.
See the [Models contracts](../README.robot.md) for related topics and [test setup](../README.robot.md#run-and-test).

- For a connection that cannot renew, check [refresh storage](../../../tools/accounts/README.robot.md#saving-an-oauth-refresh)
  and [provider revocation](../../../tools/accounts/README.robot.md#provider-revocation-and-token-retirement).
- For a missing account, check [personal profiles](../../../tools/accounts/README.robot.md#own-saved-profile-metadata)
  and [company access](#company-account-opt-in-p3-8-pr-4b-part-of-49).
- For a retained credential, check [cleanup](../../../tools/accounts/README.robot.md#automatic-connection-cleanup)
  and [scheduled scans](../../../tools/accounts/README.robot.md#scheduled-connection-scans).

## Sign-in checks shared with Tools

[Tools](../../../tools/accounts/README.robot.md#oauth-callback) checks the callback,
exchanges the code and confirms a personal account. Registration checks supply
the [endpoint digest](../../../tools/credentials/registration/src/server.ts). Tool credentials supplies the
[permitted scope format](../../../tools/credentials/oauth/src/oauth-configuration.ts)
and [renewal checks](../../../tools/credentials/oauth/src/oauth-refresh-fold.ts). Tools
[prepares the request](../../../tools/accounts/README.robot.md#preparing-a-private-sign-in-request),
checks the return address and verifies the identity returned by the provider. The
[expiry check](../../../tools/accounts/oauth/retention/src/oauth-access-expiry.ts) calculates the same private reference
for [account maintenance](../../../tools/accounts/maintenance/src/connection-reconciliation.ts) and
[temporary storage](../../../tools/accounts/oauth/retention/src/oauth-retained-access.ts).
Only Tools reads that stored token for revocation.

## Verified OAuth selection (Part of #50)

`changeConnectionSelection` optionally takes a trusted configuration loader. OAuth
selection stays unavailable without it. New choices require the current profile revision.
The [configuration reader](../../../tools/credentials/selection/src/oauth.ts) can receive incomplete operator
settings. A reader must validate the full configuration before trusting it.
A missing entry has no settings and cannot authorise an OAuth call.
`readConnectionSelection` takes the same loader and an optional tool name for internal
eligibility checks. It checks that exact reviewed tool against the typed scope map and
actual saved scopes. It returns verified status, selection sequence, profile id, current
profile revision and generation only. My tools sets `requireGrant` so an empty
selection still checks the member's current tool grant. The read creates no
permit or approval.

Use `ConnectionSelectionStatus` from `@opencrane/tools-credentials-choice`
to distinguish missing access, an unverified key and a current verified account.
Only notices that ask about renewal can receive `refresh_required`. They must
never take this as permission to use the expired token.

The original selected revision pins the account. Valid same-account refresh preserves
that choice, while returned generation and revision advance. Old approvals cannot gain
release through this path: the bearer fold and release helper still refuse OAuth.
Changed configuration or policy requires reconsent. Expiry, removal, revoke, admin block,
clear and mismatched account evidence refuse. Receipt recovery confirms only the past save.
History loads before access. Reads check permission once, then compare selection, profile
and control positions, current policy and configuration. An unchanged catalogue renewal
does not refuse the read. Writes keep exact position checks inside the conditional append.
Selection and grant history failures wait for the membership decision. Saved direct and
team grants determine refusal even before OpenFGA applies a revocation. Established
refusals survive later receipt failures. No conversation
is read or watched. Tests use disposable NATS, PostgreSQL and OpenFGA with saved OAuth
fixture events. Replay performs no custody or provider work. Injector, authenticated turn
binding, final permit wiring, company OAuth and live qualification remain NOT RUN.

## Private connection custody (P3-8 PR 1)

Models uses `@opencrane/secrets` for [private storage and recovery](../../../secrets/main/README.robot.md).
Models still checks access and selects the credential. The storage journal cannot
activate a connection. An absent Kubernetes object never proves that activation
failed. The candidate reconciler requires a conflicting profile event to prevent
late appends before cleanup.

Tests use synthetic material and a local HTTP fixture. Live Kubernetes,
custody-only namespace permissions, encryption at rest, backups, restore, power-loss and
fresh-install journeys remain NOT RUN. See the [connection design](../../../../docs/specs/phase-3/p3-8-p3-9-personal-connections.md).

## Personal instance commands and reads (P3-10 PR 2, first part)

`mcpInstanceCommand`, `mcpInstanceStatus` and `mcpInstanceChange` take the checked
binding/member separately from an exact instance/profile/server reference.
Saved starts use `startupAccessGeneration`, the positive integer version of the
profile's startup access material. The fold checks it as part of the fixed instance id.
They read only that instance before checking current membership. Reads use
`readActiveMember`; writes use `authorityFence` over small membership streams and
one conditional append to the instance. No conversation history is read or watched.
Stop binds the expected sequence, run and original start. An unchanged retry returns
its original receipt even after a later run. Changed payloads conflict.
After an append, the command reads the returned position and checks the saved silo,
subject, command id, event type, principal and exact stop payload before returning a receipt.
This also applies when concurrent duplicate recovery returns another request's position.
Change reads report applied intent for that original reference, never current readiness.
A missing change is unknown. Missing instance history is refused without terminal proof.
Status excludes workload addresses, Pod ids and credential material; expired waking
intent reads as unavailable. Wake always refuses `profile_or_admission_unavailable`.
The server now exposes these commands through member HTTP routes.
Commands may omit `runGeneration`; a new command uses the current run and an
unchanged retry uses its saved original run. Explicit runs remain checked for internal callers.
`McpInstanceRefused` distinguishes foreign or missing references, conflicting input
and unavailable profile/admission prerequisites. Unexpected dependency errors stay unavailable.
`mcpAdminInstanceStop` checks the owner or admin role before reading another member's
instance. It loads the instance, membership and ownership histories before the two-second
write check. Instance history has a ten-second limit; membership and ownership histories
share a separate ten-second limit. The write check watches
`member-<adminId>` and compares it with the prepared membership position. An Admin's
stop does not watch `ownership-<silo>`, so another person's ownership change cannot
refuse it. A caller using the Owner role also watches `ownership-<silo>` and compares
its prepared position. Both roles still need current permission and applied access events.
The final check refuses an acting admin's demotion or a change to an Owner's authority.
The event records `admin_stop` and the admin's human principal. One conditional append
saves it. An unchanged retry returns the saved run and sequence after later runs.
`mcpAdminInstanceChange` checks the role once, then returns only stops made by that
admin. An owner's start or stop and another admin's stop remain unknown to the reader.
Both admin routes accept opaque ids only; the server supplies silo, actor and run.
`mcpInstanceWorkerRegistration` checks the fixed identity, original start, run,
workload digest, known Pod UID and exact revision before issuing a worker pass.
`mcpInstanceObservation` accepts the checked registration separately from report input.
It rechecks saved facts, rejects changed retries and saves one conditional append.
The append deadline uses the worker pass's remaining lifetime. Replacing the worker
cancels pending backoff and prevents later publish attempts.
It checks the saved result before returning a receipt, including duplicate recovery.
Reports store their checked `expectedSequence`; older observations may omit it.
No membership or conversation streams decide this internal worker permission.
Admin stop commands complete the command part of design row 2. Credential actions stay closed.
No worker runs a saved stop yet.
Every MCP continues to use the shared hosted installation path.

Source checks, 11 October 2026: `03e136e4f8080b154bee7b35fd2e45bafbd2cd88`.
Environment: Linux worktree after `npm ci`; disposable NATS, PostgreSQL and OpenFGA.
This was not a fresh install. Tests-first commit `07a944f6` failed all ten new tests.
PASS: both final focused runs, 277 tests each; `PG_TEST_URL` set, one worker, `nice -n 10`.
PASS: full lint, typecheck, event catalogue (116 types), Knip and changelog checks.
Both authority test files are unchanged. No full root suite ran.
Logs: `/tmp/p3-10-pr2-final-tests-{1,2}.log`, `/tmp/p3-10-pr2-lint.log`,
`/tmp/p3-10-pr2-final-typecheck.log`, `/tmp/p3-10-pr2-events.log`.
NOT RUN: independent review, HTTP journeys, live Kubernetes and fresh-install qualification.

## Personal bearer commands (P3-8 PR 2, part of #49)

`saveBearerConnection(store, binding, memberId, custody, input, material, db)` is internal
orchestration, with no HTTP route. `memberId` comes from authenticated server context.
Input names `action` (create/rotate), serverId, connectionId, profileId, changeRef,
expectedSequence, expectedGeneration and a fixed appendUntil UTC millisecond deadline.
Material is separate, bounded to 1–8192 UTF-8 bytes, and never returned or logged.
Only reviewed, published remote servers in personal account mode are accepted here.
Hosted and company profiles remain outside this slice.

The orchestration reads history and checks membership before staging with PR 1 custody.
It then starts a fresh membership check and calls the append-only command. This command
makes one conditional append; it never writes custody or a read table. It checks the
saved server revision again and stops append retries at the earliest access, stage or catalogue expiry.
Only member, ownership and member/server control streams participate in the short access check.

The operation id hashes silo, subject and changeRef. History retains retry identity beyond
NATS deduplication. A retry must recover the same private material and exact identity and
match the saved payload. Confirmed appends are read back and compared before returning.
Unknown appends retain custody; these commands never delete it. Explicit candidate cleanup
and bounded live scanning are described below.
[Personal profile history](../../../tools/credentials/history/README.robot.md)
provides `foldConnection`. It keeps old or incomplete records unavailable
and new bearer profiles `saved_unverified`. It reads no secret store and starts no work.

The existing `profile` event field holds the opaque profileId, never an editable label.
The stream is `connection-<member>-<server>-<profile>`. Identity verification,
release, broker, HTTP routes, UI and fresh-install qualification remain NOT RUN here.
Tests use real NATS/OpenFGA and disposable PostgreSQL, with a custody boundary fixture;
the existing custody tests separately exercise the private HTTP adapter.

## Personal revoke and admin disable (P3-8 PR 3, first part of row 3)

`changePersonalConnection(store, binding, actorId, input)` is exported for the personal
revoke HTTP route. Admin disable remains internal.
The binding and actor come from authenticated server context. Strict input names action
(revoke/disable), userId, serverId, profileId, changeRef and expectedSequence.
Revoke requires the current owner and the profile stream revision. It appends
`connection.revoked` with reason `owner_requested`; replay leaves the profile unavailable.
An admin cannot revoke someone else's personal profile through this command.
Disable requires a current admin, an existing saved profile and the member/server control
stream revision. It appends `connection.disabled` with reason `admin_disabled` on
`connection-control-<user>-<server>`. This blocks every profile for that member/server.
Only a later explicit admin enable could remove it; no enable command exists here.

Each command makes one conditional append. The original change reference recovers its
confirmed receipt after a lost reply, but changed retry details conflict. Membership is
checked once after preparation on both new requests and retries. Saved-history and
target failures wait for that permission decision, so a refusal takes precedence.
The final freshness and deadline checks still guard the conditional append.
No token is read or returned, and neither command deletes one.
Save checks the control stream before staging and again in its short access check.
It captures the `connection-*` category position before the final control and profile
revision checks. Its one native conditional append requires that category position to
stay unchanged. The category includes both profile writes and admin blocks, so a disable
that commits first refuses a later save, including create and new-profile reconnect.
A save that commits first remains covered by a later disable. The profile revision check
follows the category read, so competing rotations and owner revoke still refuse stale saves.
A concurrent change to any other connection also refuses this save; the caller can retry.
Other event categories do not cause an append conflict. This uses the existing store
contract without another event or a new event-store API. The shared database lock now
also keeps staging and cleanup apart; the event-store condition still stops late publishes.
Profile history stays outside the short access check. Conversation access checks are unchanged.

Regression tests pause the real append after the final check, finish disable, and then
resume create, rotation or reconnect. Separate tests disable after the final blocker read
and remove the owner or demote the admin during profile reads, on first attempts and retries.
The fixtures use real NATS, OpenFGA and PostgreSQL. Custody stays behind a test adapter.

## Closed credential operations

[Tools](../../../tools/accounts/README.robot.md#checking-a-private-credential) can close an unused operation
with `connection.operation_closed`. Its id hashes silo, subject,
event type and the closed operation id. Its principal is always `system/models`.
The fold keeps the saved generation and reference when a replacement closes. It records the
closed operation id and generation, so a retry refuses before staging and a fresh rotation
skips that generation. The private journal pins Secret names permanently: closing generation
2 means the next rotation stages generation 3. Closing a first create leaves its profile id
unavailable; a fresh connect needs a new id.

## Cleanup test fixtures in Models

The [saved profile tests](../../../../tests/integration/models/credential-custody/test/connection-custody.test.ts) exercise
[scheduled scans](../../../tools/accounts/README.robot.md#scheduled-connection-scans)
and the cleanup handler. See the [profile lock](../../../secrets/connections/staging/src/connection-stage-lock.ts)
for the current lock deadline. The earlier timings below describe the original tests.

The exhausted-retry test waits for the real PostgreSQL lock without an acquisition
deadline in its fixture. Production keeps the 100 ms acquisition deadline, covered by
the separate contention tests. That deadline includes opening a database connection;
expiry can consume a queue attempt before it sends DELETE. A failed job alone therefore
does not prove six DELETE requests were sent. The fixture passes its isolated database
directly to the cleanup handler and records the number of DELETE requests in each attempt.
It waits for `deadLetters` to report the failed original before asserting six attempts,
one DELETE per attempt and five retries. It then checks interval cleanup and that the
same failed original remains saved.
The bearer connection fixture also waits for its real database lock. Its custody-error
tests must reach custody before checking the refused save. The explicit contention test
passes the production database adapter and keeps the 100 ms deadline.
The scan fixture waits for the page-completion log callback. It has no separate polling
deadline that can expire while a slow page is still running; the test timeout still applies.
The shared candidate fixture uses the same waiting database adapter as the retry test.
The two contention tests use the production database adapter for the competing operation
and keep its 100 ms acquisition deadline. Their lock holder waits for its real lock.
Other cleanup tests wait for their real lock so a slow
connection cannot replace the condition they intend to check with an early refusal.
The 53-candidate paging test awaits every stage, checks all 53 copies exist before
scanning, and compares the full list of returned names with the saved names.
Each name must also have exactly one deletion
with the original UID and resourceVersion. Both uninterrupted and restarted scans keep
these checks. The restart waits for its remaining page to finish before checking deletion.
A regression advances the monotonic clock by 101 ms on each of the first two real pool
acquisitions. With the production acquisition deadline, it reproduces main run 40102123525:
the first page examines 25 candidates but deletes only 23. Those connections arrive too late
to use their locks, so reconciliation retains the candidates. The fixture waits for the
real locks without changing production's 100 ms limit. No sleep or retry is added.
A second regression advances the same clock during one real pool acquisition before
idle cleanup. It reproduces an early retained result rather than the expected deletion,
then passes with the shared waiting fixture.
The paging fixture reads its one saved revocation from NATS before starting the scan.
All 53 generations share that unchanged history. Its read fixture checks the requested
profile and starting position, then returns fresh copies of the saved rows. It restores
live reads before checking that the event store still holds exactly one revocation.
This keeps per-candidate live read deadlines out of a test about paging. Other cleanup
tests keep their real NATS reads, including the history-failure and late-activation cases.
A regression fails the second and third live reads. Without fixed history, the first
page again examines 25 candidates but deletes 23. The paging fixture uses the confirmed
history instead, without retrying a failed candidate or weakening its exactly-once checks.
The mixed-page test uses two real NATS stores and retains the other silo's current copy
without adding anything to the worker's store. Timer tests check the default at 899,999
and 900,000 milliseconds and retry an unknown page after an intervening success.
Row 3 is complete apart from live qualification. Live Kubernetes, provider and
fresh-install qualification: NOT RUN. Next for #49 is row 4, company opt-in and selection.

### Cleanup checks under load, 24 October 2026

Source: `0262b63d5eec38dbc95b8a8a6cd0e220d6c739ed`. Run in this branch's worktree after `npm ci`, with
Node 22.23.3, real NATS fixtures and disposable PostgreSQL 17.6 databases.
The PostgreSQL container uses a dynamically assigned loopback port and is removed
with its volume after testing. A fresh application install was not run.

PASS: full lint, typecheck, Knip, changelog checks and the event catalogue (153 types).
PASS: event security rules (438 tests); their file and event contracts stayed unchanged.
PASS: seven focused cases covering paging, history failure, slow connections and contention.
The full-file runs below also cover the requirement to run changed tests twice.

Expected FAIL: the three failing-first commits reproduce two slow lock acquisitions
(`f4a1d3e42`), one slow acquisition before idle cleanup (`8170e9aac`), and two
unavailable history reads during paging (`00eca82f1`). The paging failures both show
25 examined and 23 deleted. The original main case finished in 707 ms.
It changed deletion counts, not examination counts. Candidate names are unique and sorted.
All saves finish before scanning. Retention after a dependency refusal changes deletion counts.
Production retains that behaviour and its deadlines.

Earlier attempts stay recorded below. Waiting for the real lock fixed the idle
cleanup failure found during the first parallel run. A focused contention check then
failed before its holder acquired a lock; the final fixture waits for the holder and
keeps the production deadline on its competitor. The later paging failure at `e112f77ae`
remained FAIL. Temporary diagnostics did not capture which dependency caused those
refusals. A separate controlled history failure reproduced the same count mismatch.
The final paging fixture loads its confirmed history before scanning.
An initial lint check rejected the async history fixture; the final source fixes it.

| Earlier attempt | Source | Run | Target | Companion |
| --- | --- | --- | --- | --- |
| Initial checks | `eb45b4c35` | 01 | PASS 122 passed, 0 failed | PASS 27 passed, 0 failed |
| Initial checks | `eb45b4c35` | 02 | PASS 122 passed, 0 failed | PASS 27 passed, 0 failed |
| Initial checks | `eb45b4c35` | 03 | PASS 122 passed, 0 failed | PASS 27 passed, 0 failed |
| Initial checks | `eb45b4c35` | 04 | PASS 122 passed, 0 failed | PASS 27 passed, 0 failed |
| Initial checks | `eb45b4c35` | 05 | PASS 122 passed, 0 failed | PASS 27 passed, 0 failed |
| Initial checks | `eb45b4c35` | 06 | PASS 122 passed, 0 failed | PASS 27 passed, 0 failed |
| First parallel run | `eb45b4c35` | 01 | PASS 122 passed, 0 failed | FAIL 121 passed, 1 failed |
| Shared lock wait | `4758bdd0e` | 01 | PASS 123 passed, 0 failed | PASS 123 passed, 0 failed |
| After waiting for locks | `e112f77ae` | 01 | PASS 123 passed, 0 failed | PASS 123 passed, 0 failed |
| After waiting for locks | `e112f77ae` | 02 | PASS 123 passed, 0 failed | PASS 123 passed, 0 failed |
| After waiting for locks | `e112f77ae` | 03 | PASS 123 passed, 0 failed | PASS 123 passed, 0 failed |
| After waiting for locks | `e112f77ae` | 04 | PASS 123 passed, 0 failed | PASS 123 passed, 0 failed |
| After waiting for locks | `e112f77ae` | 05 | PASS 123 passed, 0 failed | PASS 123 passed, 0 failed |
| After waiting for locks | `e112f77ae` | 06 | FAIL 122 passed, 1 failed | PASS 123 passed, 0 failed |
| Saved history | `266c8f6a4` | 01 | PASS 124 passed, 0 failed | PASS 124 passed, 0 failed |

The initial companion ran `bearer-connections.test.ts`. Every later companion
ran the full `connection-custody.test.ts` file alongside the target.
Twelve targeted diagnostic runs passed three paging cases each; both diagnostic
full-file companions passed 123 tests. Those runs did not replace a failed result.

The final sequence starts a fresh target and companion process together for each row.
Both run the full file with `nice -n 10`, one Vitest worker and separate service fixtures:

```sh
nice -n 10 node node_modules/vitest/vitest.mjs run \
  tests/integration/models/credential-custody/test/connection-custody.test.ts --maxWorkers=1 \
  --reporter=default --reporter=json --outputFile.json=<per-run-file>
```

| Run | Target | Companion | Target elapsed seconds |
| --- | --- | --- | ---: |
| 01 | PASS 124/124 | PASS 124/124 | 187.01 |
| 02 | PASS 124/124 | PASS 124/124 | 169.69 |
| 03 | PASS 124/124 | PASS 124/124 | 190.89 |
| 04 | PASS 124/124 | PASS 124/124 | 207.55 |
| 05 | PASS 124/124 | PASS 124/124 | 145.19 |
| 06 | PASS 124/124 | PASS 124/124 | 115.06 |
| 07 | PASS 124/124 | PASS 124/124 | 116.92 |
| 08 | PASS 124/124 | PASS 124/124 | 113.63 |
| 09 | PASS 124/124 | PASS 124/124 | 163.21 |
| 10 | PASS 124/124 | PASS 124/124 | 173.48 |
| 11 | PASS 124/124 | PASS 124/124 | 139.27 |
| 12 | PASS 124/124 | PASS 124/124 | 143.56 |
| 13 | PASS 124/124 | PASS 124/124 | 142.23 |
| 14 | PASS 124/124 | PASS 124/124 | 144.19 |
| 15 | PASS 124/124 | PASS 124/124 | 194.92 |
| 16 | PASS 124/124 | PASS 124/124 | 174.01 |
| 17 | PASS 124/124 | PASS 124/124 | 131.61 |
| 18 | PASS 124/124 | PASS 124/124 | 126.6 |
| 19 | PASS 124/124 | PASS 124/124 | 111.01 |
| 20 | PASS 124/124 | PASS 124/124 | 149.38 |
| 21 | PASS 124/124 | PASS 124/124 | 167.56 |
| 22 | PASS 124/124 | PASS 124/124 | 151.94 |
| 23 | PASS 124/124 | PASS 124/124 | 150.08 |
| 24 | PASS 124/124 | PASS 124/124 | 127.72 |
| 25 | PASS 124/124 | PASS 124/124 | 139.19 |
| 26 | PASS 124/124 | PASS 124/124 | 148.35 |
| 27 | PASS 124/124 | PASS 124/124 | 174.13 |
| 28 | PASS 124/124 | PASS 124/124 | 187.47 |
| 29 | PASS 124/124 | PASS 124/124 | 172.81 |
| 30 | PASS 124/124 | PASS 124/124 | 146.7 |

Logs, JSON results and CSV rows for every attempt are under `/tmp/ci-flakes-10/`.
The final 30 pairs are in `final-30/`. Earlier failures remain FAIL for their recorded source.
NOT RUN: the full root suite and fresh-install journeys, as scoped. CI is left to the
orchestrator after the draft pull request is opened.

## Verified personal bearer keys

The [personal-key API](../../../../docs/api/personal-keys.md) describes the product flow.
[Tools](../../../tools/accounts/README.robot.md#saving-a-personal-key) supplies the checks for
`saveBearerConnection`. [The identity review](../../../tools/credentials/registration/src/identity.ts) binds the
registered address to a free, read-only tool and a published catalogue digest.
[Agent Gateway](../../../../apps/agent-gateway/README.robot.md#personal-key-verification)
owns the network call. `identityEvidence` binds the verified subject to the original
review. Keep failed identity checks ahead of staging the key.

[The independent review](../../../tools/credentials/bearer/src/bearer-connections.ts) checks the selected connection,
its exact publication sequence, expiry and free read-only identity tool. Both peers
can compare `reviewDigest`, derived from silo, member, server, connection, publication,
endpoint digest, expiry, tool name, tool revision and catalogue revision. It contains
no credential and confers no permission.

For the final personal key check only, Approver passes a `PersonalKeyReview`
to `requirePersonalConnectionAccess`. [Connection positions](../../../tools/credentials/choice/src/connection-positions.ts)
bind the saved member, ownership, grant and team streams to the first check.
Compare those stream positions with the event log position recorded before
checking access. The MCP stream must still have the original publication
sequence. Reuse the normal authority deadline. Other callers still perform a
single read or check their own write as before.

Models keeps `oauthConfigurationDigest` with the OAuth settings it checks.
Tools uses that same digest to [record settings edits](../../../tools/accounts/README.robot.md#recording-oauth-settings-edits).
`connection.created` or `connection.refreshed` holds safe verification metadata beside
its existing activation references. The stored key stays in the existing custody adapter.
`selectedPersonalAccount` shares bearer and OAuth eligibility between selection, turn
admission and release. [Profiles](../../../tools/credentials/profiles/README.robot.md) compares
the saved selection and account identity. A changed account cannot restore a selected
profile. Legacy unverified keys remain unavailable to the broker. The custody reader
selects its explicit bearer format only after the existing broker checks and release
audit. Its default remains OAuth.

## Explicit personal account selection (P3-8 PR 4a; Part of #49)

Base dependency #523 landed as `e3f593bf6d41ae465e3c49cb43f7444c4120c968`.
`connection-selection.ts` exports the checked command used by the own-selection HTTP route.
`changeConnectionSelection(store, binding, userId, input)` takes the authenticated user
separately. Strict input has action (select/clear), serverId, connectionId, changeRef and
expectedSequence. Select also requires profileId and the checked profileRevision.
Personal selection accepts `allowedAssistantIds` (at most 100). Each change uses the
same conditional append and raises the selection revision. Omitted lists preserve
the existing consent on a new selection; original retries preserve their saved fields.
[Assistant consent](../../../tools/credentials/consent/README.robot.md) interprets
an absent list as the owner’s own personal
assistant only, using its saved creation event. An empty list allows nobody.
Tool preparation, personal call preparation and final release share that decision.
`personal-tool-context.ts` prepares the route, policy and signed selection before
the decision starts its short access check. The gateway supplies only
`PersonalPreparation` for this request. It gives the permission check a public
configuration reader and optional renewal. The broker retains the profile lock
and private credential reader. Route and account preparation reuse
one MCP history. `readPersonalKeyAssistant` retains the first assistant creation
event for legacy consent and checks only new rows before every use. Turn preparation
reads this summary alongside the selected account check. The shared call-context type lives
with personal account facts, so MCP parsing does not import its caller.
Release still checks the exact selection revision before and after custody reads.
The command takes optional `SelectionDependencies` as its fifth argument.
The reader takes optional `PersonalSelectionRead` settings as its fifth argument.
Clear has no profile fields. It names the saved connection when a choice exists,
even after re-registration clears the current installation. With no saved choice,
it names the current installation. Select requires the current installation and an
accepted review of the latest tool list. Bearer saves share this server check.
The caller cannot choose another owner. Receipts contain status, sequence and changeRef. Reusing a reference with changed fields conflicts, including after
broker deduplication expires. Concurrent identical commands recover the original receipt.

The command reads profile, control and server facts before member/tool access checks.
It keeps any history or conflicting-retry error until current access has been checked.
A removed member receives the same refusal whether those reads succeed or fail.
It checks applied grant and team receipts and watches their exact streams. The event store
repeats the checks inside one conditional append and binds them to the global log position.
An unrelated concurrent append can therefore refuse a save; callers may retry unchanged.
No conversation history enters the two-second access check.

`foldConnectionSelection` from `@opencrane/tools-credentials-history/selection`
rebuilds the explicit choice from
`connection-selection-<user>-<server>`. `readConnectionSelection` checks current facts
and access once. Replay keeps the highest observed position; older rows cannot restore
a cleared choice. Missing, cleared, rotated, revoked, disabled, incomplete and replaced
profiles choose nothing. Selection preserves the saved identity status and never grants access,
reads custody, calls a provider or falls back to another profile. Connecting never selects.
Tests use bearer fixtures with real NATS, PostgreSQL and OpenFGA. Company opt-in is
recorded separately below. Personal key entry, verified selection and per-call release
use this same selection. Company-account live turns remain later work.

The expired-catalogue fixture derives both dates from one timestamp. Its five-minute
lifetime must remain valid even when the clock advances between reads. A regression
advances the clock by one millisecond per read, checks the discovery data against its
schema and still requires `Selection conflict` without saving a choice.

## Shared account checks

The [Tool account readers](../../../tools/accounts/README.robot.md#own-saved-profile-metadata)
use the same rules for interpreting events as the commands and credential checks here.
[Profiles](../../../tools/credentials/profiles/README.robot.md) checks membership and
confirms the saved event when [Models](../../../tools/credentials/bearer/src/bearer-connections.ts) requests a write.
The following readers are shared with account lookups.

- [connectionAccount and verifiedBearerAccount](../../../tools/credentials/profiles/src/account.ts) interpret
  the saved activation. [Credential release](credential-release.ts) passes the saved
  decision and account to the [release checks](../../../tools/credentials/release/README.robot.md).
  Keep the live access check and the conditional append in Models.
- [connectionServer](../../../tools/credentials/registration/src/server.ts) checks the reviewed server and endpoint.
  [Bearer saves](../../../tools/credentials/bearer/src/bearer-connections.ts) and [OAuth renewal](../../../tools/accounts/oauth/renewal/src/oauth-refresh.ts) use it too.
- [connectionOperationId](../../../tools/credentials/oauth/src/oauth-refresh-fold.ts) derives the original operation id
  used by saved changes and renewal.
- [validSelectionIdentity](../../../tools/credentials/history/src/selection.ts) checks who made a choice and
  which stream recorded it. Rebuilding a selection needs that same check.

These helpers work on the values supplied by the caller. They perform no storage reads.
Tools checks current permission before returning a profile or receipt.

## Typed selection command refusals

`SelectionInputInvalid` identifies invalid command input. `SelectionConflict` identifies
stale facts or changed retry payloads. Tool permission denial uses `MemberAccessRefused`;
unavailable permission checks remain dependency failures. HTTP maps types to fixed replies
without matching error strings or returning causes. History loads before the short write
check, but access refusal takes precedence over history errors. Original receipts and
clear-after-replacement behaviour are unchanged.

## Company account opt-in (P3-8 PR 4b; Part of #49)

[Tools](../../../tools/accounts/README.robot.md#company-account-choice) records the
admin’s choice. The `@opencrane/tools-credentials-company/company-opt-in` entry point supplies the
[shared checks](../../../tools/credentials/company/src/company-opt-in-fold.ts) for `id`, `Choice`, `subjectFor` and `validIdentity`.
[Company key creation](../../../tools/credentials/company/src/company-bearer.ts) and [selection](../../../tools/credentials/company/src/company-selection.ts)
use the saved choice before considering a profile.

`foldCompanyOptIn(rows, installation)` requires the current silo, serverId, connectionId
and registrationRevision. Absence means disabled. Re-registration invalidates old opt-in,
even if discovery reuses the connection id. Old duplicate rows cannot restore removal.
Replay starts no work. Personal `connectionServer` eligibility is unchanged.

## Company bearer creation (P3-8 PR 4d; Part of #49)

`saveCompanyBearerConnection` supports internal creation and rotation. Authenticated context supplies the
silo and admin custodian. Strict input supplies serverId, connectionId, profileId,
registrationRevision, optInRevision, expectedSequence (zero), changeRef and appendUntil.
Company subjects use `connection-company:<serverId>:<profileId>`; custody has no userId.
The shared profile lock covers history, immutable staging and one conditional append.
History loads before the short membership check. Opt-in and registration positions are
compared separately; the append callback also orders publication against access changes.
One admin permission decision follows preparation, including failed preparation.
`MemberAccessRefused` survives preparation errors and later lock-release failures.
The command captures membership positions before that decision. After staging,
`ownershipWriteAccess` checks those same positions and starts the two-second publication
deadline. It does not ask IAM again. Changed membership still prevents publication.
Exact retries compare the saved data and private material, UID and version. Unknown
publication retains material. Replay preserves silo ownership and custodian metadata.
The result is `saved_unverified`. Company revocation, selection, release,
HTTP routes, routine creation and verified account checks remain unavailable.
Company bearer generations stay outside personal cleanup and private OAuth material reads.
Tests use real NATS, OpenFGA and PostgreSQL with the existing local custody fixture.
Fresh-install and production Kubernetes qualification: NOT RUN.

## Company bearer rotation (P3-8 PR 4e; Part of #49)

The internal company save accepts strict `action: rotate` input with positive
expectedSequence and expectedGeneration, alongside the existing creation fields.
Creation still requires expectedSequence zero and has no action or generation input.
Trusted context supplies the silo and current admin. Rotation requires the recorded
custodian; another admin cannot take custody through this operation. The installation,
registration, opt-in revision and endpoint must match the saved profile and current
server. The profile lock covers history, staging and one conditional append.

Immutable custody stages N+1 before `connection.refreshed`. Membership positions,
server and opt-in positions, and deadlines are checked after staging. Preparation
failures, including malformed input and invalid credential material, wait behind one
current admin permission decision. Invalid input cannot choose a profile lock or start
staging. An established MemberAccessRefused survives later lock-release failure.
Exact retries compare saved metadata, supplied material and pinned UID/version,
recovering the original receipt
even after another rotation or transport deduplication expiry. A lost stage reply can
recover only when custody recorded the exact identity. A lost unrecorded create reply
still refuses; copied fields cannot prove identity. Unknown append retains both copies.

The pure company fold accepts only ordered, matching creation and rotation records.
Replacements remain saved_unverified and unselected. Replay reads no custody material,
deletes nothing and calls no provider. Company cleanup, transfer, verification,
revocation, disable, routes, selection and use are outside this change.
The real-store/custody tests cover concurrent retries, lost replies, changed bindings,
UID/version mismatch, stale inputs, current admin refusal, staging races and schema
separation. Removed and demoted admin tests require the typed refusal for zero expected
generation, empty material and oversized material. These and current-admin cases require
exactly one permission decision and membership read, no staging or append, and unchanged
unverified company history that personal account use still refuses.
Fresh-install and production Kubernetes qualification: NOT RUN.

## Private single-request credential broker (Part of #49)

`credential-broker.ts` has no public export or route. It takes authenticated request
context and reads the exact saved allowed decision. Concurrent requests on one server
keep separate personal selections, custody reads and release audits, including when
their dispatch admissions overlap. [Authz](../../../authz/tools/src/mcp-position.ts)
checks the saved positions before the release and again before the send.
Ownership, selected profile,
verified account, generation and scopes come from saved records. The existing
selection check validates current configuration and tool scopes. The personal broker
still refuses company releases. The separate company audit check verifies its frozen
routine run, explicit company choice, synthetic verified account identity, current
published free Allow rule and exact tool revision. Its trusted caller supplies current computer, turn,
requester/assistant permissions, approval and budget checks through `prepareAccess`.
No production caller supplies this contract yet.

The broker holds the shared profile lock through release confirmation, exact
UID/version custody reads and the private callback. Validation, history and lock
failures wait behind one permission decision. An established MemberAccessRefused
keeps its identity through later audit, expiry and unlock failures. Release audit
confirmation precedes every custody read, so an audit outage reads no material.
A custody failure can leave a saved audit, which grants no retry or resend. A lost lock session refuses the send.
Only the access token reaches that callback. A RAM reference expires within 30 seconds; final authority keeps its original
deadline, capped at two seconds. References are dropped before awaiting the callback.
JavaScript does not guarantee secure erasure, and the callback must not retain material.
The callback is invoked once; failures never grant another invocation. A fresh audit
append is required. Duplicate or unknown append outcomes cannot send. `recover` reads
the original receipt only; restart never rebuilds a lease from that receipt.

Release records prove authorisation, not upstream success. The personal broker added no
public API field; the separate company audit has its own strict release variant. Request
context uses existing audited names and digests. Security rules and
both authority test files remain unchanged. Tests use real NATS/PostgreSQL and the real
custody adapter against a synthetic HTTP transport. A recording HTTPS fixture now also
checks the governed personal path. Replay checks invoke the operator's Node entrypoint
directly and retain their ten-second deadline. The hostname case holds the dispatch
clock so that it reaches certificate verification; separate expiry cases check the limit.
The models process needs
`CONNECTION_CUSTODY_FILE`. OAuth also needs `MCP_OAUTH_CONFIGURATION_FILE`, a JSON
object keyed by server id, reread on each use. Bearer selection instead checks the
saved identity-tool revision and account evidence against the current reviewed policy.
Identity verification and dispatch check encoded text for credentials in the same helper. Identity
subjects containing the key or a continuous part of at least eight characters are
refused before staging or append, including nested URL encoding and base64.
The selected profile, current generation, scope, review and access bind the signed
turn, approval and permit. A
confirmed release
append comes before the allowlisted outbound header. Caller cookies, alternate keys and
profile headers do not reach the tool server. A missing audit or changed access sends
nothing. Dispatch checks later turn and computer activity before reading the credential.
It rechecks loaded memory references and current memory grants during the renewed
two-second access check. A fact forgotten after permit issue refuses release.
The gateway's reply scan is best effort. It checks decoded JSON keys and values,
their joined text, text blocks, serialised JSON and the remote content type. It checks
the full released access token and long continuous parts, including in base64 and
URL-encoded text. A match returns a fixed JSON-RPC error with no upstream data. Other
valid upstream JSON-RPC errors also return that fixed error. The gateway sets its own
content type.

The scan cannot recognise every copied credential. A remote server can arrange
fragments so the scan does not see them together as one long piece. Those fragmented
echoes are an accepted residual risk. The trust boundary is the reviewed,
admin-approved tool server: only that server receives a personal credential, and
only for a call with a current Allow rule or approved Ask.
After each wait, [the request check](../../../tools/mcp/dispatch/src/mcp-dispatch-request.ts) refuses a
disconnected caller or an expired permit. The original access deadline still applies.

For an installed route, pass the original bytes, checked destination and optional
signed Memory context to [local delivery](../../../tools/local/README.robot.md).
Keep the permit map and permission checks with the dispatcher.

For a remote call, [Tools](../../../tools/remote/README.robot.md) selects the
fields the network client needs. [Personal delivery](personal-mcp-dispatch.ts)
prepares the broker before budget admission and supplies the outcome recorder
before the broker releases the key. Pass the credential only to the sender.

For published tools, [dispatch](mcp-dispatch.ts) requires both `status` and
`outcome.kind` to be `appended` for the start. The store also returns an
`appended` status when it finds a previously saved command. In that case
the outcome is `duplicate_saved`. A duplicate or a missing outcome allows
neither a send nor a refusal record against the earlier call.

An uncertain HTTPS result stays unknown and cannot be resent. Company dispatch and
fresh-install provider qualification remain NOT RUN.

The company path uses `routine-company-release.ts` to check a frozen run, current
choice, verified account and free published tool before `confirmCredentialRelease`.
The requested tool needs a configured scope mapping. Every required scope must be
present in both the verified account and the run's saved scope limit. Another usable
tool cannot make the requested tool eligible.
The audit helper then claims one audit. The personal broker still refuses company
decisions. The profile reader is injected; no production company verification
reader or caller is registered.
No company material is read. Company activation and routine execution remain unavailable.
Tests use disposable NATS, PostgreSQL and OpenFGA with synthetic verification.

The company audit now requires one exact owner Ask before claiming a release.
The request, human approval and models use must be the only three saved Ask
events. The request expires within 15 minutes. Its strict routine binding must
match the release and frozen active run. The caller's current access check and
the exact Ask stream position are checked again before the audit append. The
current registered destination, tool revision, catalogue schema and account
profile must still match. An unchanged catalogue check keeps the saved policy
revision valid even though the server stream position advances. A failed read,
extra use or changed field refuses.
No production company sender or custody hand-off is enabled by this check.

## Explicit company selection (P3-8 PR 4s; Part of #49)

The server can reuse `companySelectionFacts` with a trusted profile reader for a
routine's post-wake company check. It reads the exact saved company profile, MCP
server, opt-in and OAuth configuration. The server also checks the owner's selected
profile and frozen account and scopes. This exported helper does not release a
credential or grant a tool call. The production reader checks saved account evidence
and exact custody identity, but no live confirmation writer or execution entry uses it.

`changeConnectionSelection` accepts optional `ownerKind: personal | company`. Omission
keeps personal behaviour. Company selection requires current requester membership and
tool rights, current opt-in and a reviewed personal-mode installation.
The [profile reader](../../../tools/credentials/choice/src/connection-selection.types.ts) receives saved company
history before the short access check. Saved history alone does not prove
credential custody. The [selection check](../../../tools/credentials/company/src/company-selection.ts) accepts a
reported account only after checking its status and ownership.
Its verified result binds silo, server, installation, profile revision, generation,
accountDigest, configurationDigest, actual scopes and expiry. The command needs at least
one enabled reviewed tool with its required scopes, plus the protocol scopes.
The append rechecks profile, opt-in and publication positions and configuration.
Only accountDigest, siloId, generation and ownerKind extend the saved choice.

`readCurrentCompanyProfile` reads only a saved `oauth_confirmed` company record and
checks its exact credential reference, UID and resource version through connection
custody. It returns the saved issuer/subject digest, actual scopes, configuration
digest, expiry and checked custody record version. A missing, changed or failed
custody read refuses without exposing private details. The routine preflight repeats
this read in its guarded check.
No production company OAuth confirmation writer is installed. Bearer saves remain
`saved_unverified` and cannot use this reader. The synthetic reader in
`test/company-selection.test.ts` is test evidence only, not live company activation.
The existing personal dispatch reader refuses company choices, including when a personal
profile has the same id. No broker, custody, sender or routine behaviour changes.
Exact retries recover the original choice after clear or loss of profile eligibility.
Replay uses only saved selection events and grants no tool access.
