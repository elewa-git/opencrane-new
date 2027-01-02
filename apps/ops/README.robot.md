# Operator replay

Use `@opencrane/people` for saved membership and ownership checks.

For people, read [README.md](README.md) first.

`@opencrane/ops` rebuilds the `members`, `groups`, `providers`, `model-access`,
`mcp-catalogue`, `computers`, `budgets`, `audit`, `conversations` and `memory` PostgreSQL
projections or the `openfga` authorisation projection from the silo's complete
`EVENTS` stream. The replay entrypoint never publishes events or runs reactions. Run it from the
repository root on Node 22.

The worker and the server use `SandboxClient` from `@opencrane/isolation-workloads-kubernetes`.
The package backup inventory uses the same library to check computer labels,
ownership of the home volume and suspension. These checks perform no writes.

## Prepare event delivery

Run `npm run provision` from the root with the silo's NATS command credentials.
The [setup job](src/provisioning/provision.ts) requests three replicas for
`EVENTS` by default. Local single-server tests set `NATS_REPLICAS=1`. It calls
`provisionDispatcher` from `@opencrane/handlers-dispatcher` after the stream
is ready and closes its connection on success or failure. A failed setup
must be resolved before starting the workers. The job has no retry loop.

## Hosted image check jobs

The [dispatcher](src/worker.ts) uses the
[Tools handler](../../libs/tools/hosted/registration/src/hosted-image-check.ts)
from `@opencrane/tools-hosted-registration/image-check`.
It subscribes `check-hosted-image` to saved hosted registrations and
`mcp.image_check_requested`. It reads the exact saved event and current attempt
before using private inputs. Check its platform against the [supported Linux images](../../libs/events/tools/registration/src/platform.ts).
The [Ops launcher](src/dispatcher/images/checks.ts) starts Cosign, Syft, the Python
licence checker and Grype without a shell. Each verifier selects its own arguments,
environment, working directory and limits. The operator file cannot supply a callback.
The [image worker](../../infra/clamav/image-worker.mjs)
uses [Hosted admission](../../libs/tools/hosted/admission/src/image-scan.ts) to claim one scan
in the MCP stream. The [Ops image walk](src/dispatcher/images/image-walk.ts)
starts the [Python reader](src/dispatcher/images/image-walk.py) and uses the
[malware client](../../libs/tools/images/malware/README.robot.md) on every regular file.
The [Ops writer](src/dispatcher/images/image-admission-writer.ts) verifies the
original clean proof both before reading and before writing to that same stream. A duplicate job or
lost result reply reads the claim or original result; it cannot start a second
scan. Replay only rebuilds missing jobs from event history and never scans.

Ops passes the path in `HOSTED_IMAGE_CUSTODY_FILE` to the
[local scanner inputs](../../libs/tools/images/inputs/README.robot.md). The
[settings contract](../../libs/tools/images/contracts/src/settings.ts) checks `silo`,
`bundleDirectory`, `trust` (`version`, `repository`, `publicKey`, `revoked`),
`scanner` (`url`, `caFile`, `privateKeyPath`, `issuer`, `imageDigest`,
`manifestDigest`) and `tools` (`cosign`, `syft`, `osiPath`, `reviewPath`,
`binaryPath`, `databasePath`, `databaseDigest`). Private values live in the
named files, not in this setting or events. The configured repository must equal
the saved pinned image repository. The bundle lives at
`<bundleDirectory>/<silo>/<imageDigest>/`. It holds `manifest.json`,
`config.json`, `signature.json` and digest-named files in `blobs/`.
Both image preparation and the separate checks read the current saved attempt
before using the bundle. A different attempt or platform cannot reach the tools.
The layer walk checks file lengths and image hashes before any result can be saved.
[Tools](../../libs/tools/catalogue/README.robot.md#hosted-publisher-verification)
checks signatures, licences and reported vulnerabilities with separate programs.
Their valid failure results are saved with the clean malware scan as a rejected
`mcp.image_checked` result. Checks skipped after a failure say `not_run`. Tool outages
still leave the original scan claim without a result, so retries cannot scan again.
The Grype receipt must have the same verdict as Grype's outcome. A missing receipt or
different verdict leaves the claim without a result. The queue test uses a local
authenticated scanner and the real checked writer to confirm one saved refusal for
each independent check, and reads that result on delivery of the original event again.
The same test checks unavailable signature, licence and Grype outcomes, a missing or
different Grype receipt, malformed evidence and a lost scanner reply. None can save
an image decision. The input adapter replaces file and configuration errors with
`Trusted image inputs unavailable` before the queue can log or save them. A canary
test checks the queue log, failed job and public error for private content and paths.
Missing custody, changed settings, stale databases and tool outages leave the image
unadmitted. Failed queue jobs remain visible to the operator and are retried at
dispatcher startup. Hosted execution remains disabled.

`test/tools/hosted-image-local-tools.test.ts` builds the inert reviewed image from
`libs/tools/images/licences/test/hosted-licence-fixture.py`. It uses the installed,
checksum-pinned Cosign and Syft binaries with the real input adapter, local HTTPS
scanner and checked queue writer. A bad signature saves one rejection, and queue
restart does not scan again. Wrong silo, attempt, image digest, repository and actor
inputs are refused. Cancellation before the claim saves nothing. The clean case
stays `checking` because the fixture has no fresh pinned Grype database. Missing
tools skip this local journey; that is not image qualification. A replacement
program that prints a success string also leaves the attempt checking. The scanner verdict
is a fixture, and hosted execution remains closed.

## Test dependencies

[Server tests](../server/test/README.md) import `SandboxClient` from
`@opencrane/isolation-workloads-kubernetes` and the lifecycle handlers, computer history, suspend and
resume functions from `@opencrane/computers-lifecycle`. They use
[`@opencrane/memory-cleanup/memory-cleanup`](../../libs/memory/cleanup/README.md)
for memory cleanup.

The remaining shared fixtures control a [routine clock](test/support/routine-clock.ts),
[claim due work](test/support/routine-claim.ts) or exercise
[scheduler handover](test/support/routine-handoff.ts).
The [test dependency rules](../../.dependency-cruiser-tests.mjs) allow these
three helpers only in the Server tests that already use each one. Run
`nice -n 10 npm run lint:deps` to check imports between apps.
The replay tests also start the Ops command with
[checks for unexpected live work](test/support/routine-effects.ts).

## Delegated task worker

`npm run worker -w apps/ops -- delegations` fills the delegation and computer-root
tables using only the projection reader settings and `DATABASE_URL`. It runs no
reactions. Offline rebuilding is available through `ProjectionRunner.rebuild(delegations)`
with readers/workers stopped; `npm run replay -- delegations` is not supported yet.

## Inspect without changing state

Set the projection reader's `NATS_URL`, `NATS_CA_FILE`, `NATS_CERT_FILE`,
`NATS_KEY_FILE`, `NATS_NKEY_SEED_FILE` and `NATS_INBOX_PREFIX`, then validate
that every global sequence through the reported stream head can be read:

```sh
npm run replay -- members --dry-run
npm run replay -- mcp-catalogue --dry-run
npm run replay -- model-access --dry-run
npm run replay -- computers --dry-run
npm run replay -- budgets --dry-run
npm run replay -- audit --dry-run
npm run replay -- conversations --dry-run
npm run replay -- memory --dry-run
npm run replay -- openfga --dry-run
```

Dry-run prints the event count and changes nothing. A sequence gap, an early end
or an unavailable stream exits non-zero. The configured NATS identity needs read
access to the `EVENTS` stream but never publish access. Missing history is refused
after a one-second idle bound rather than waiting indefinitely.

## Rebuild PostgreSQL projections online

Set the same NATS reader settings and `DATABASE_URL`, then run:

```sh
npm run replay -- members --verify
npm run replay -- mcp-catalogue --verify
npm run replay -- model-access --verify
npm run replay -- computers --verify
npm run replay -- budgets --verify
npm run replay -- audit --verify
```

Audit replay rebuilds its metadata in a single transaction under the runner lock,
without shadow tables or reactions. It preserves the table and its grants; failure
rolls back both data and checkpoints. Run its worker with `node
--experimental-strip-types apps/ops/src/worker.ts audit`.

The normal projection runner and the tool share a PostgreSQL advisory lock. The
tool replays the selected projection into shadow tables, compares them with the
incremental tables at their checkpoint when `--verify` is present, catches up to a fresh stream head,
then locks its tables in reader order and replaces their contents and the
checkpoint in one transaction. Keeping the live table objects preserves their grants.
Readers may wait briefly but cannot see partial state. A repair that changes state bumps
the projection's generation, so readers reload; members
WebSocket subscribers restart from position 0. An equal verified rebuild does not. Events appended after the captured head are
processed by the normal runner after the switch. A replay error drops the shadow
tables and leaves the live projection and checkpoint untouched.

Use a PostgreSQL role allowed to create and drop shadow tables, replace the live
projection contents and take advisory locks. Run only the upgraded projection runner: an
older writer does not take the lock and is unsafe during this operation.

## Run the live memory worker

`npm run worker -w apps/ops -- memory` maintains the current memory and search tables.
Set `DATABASE_URL`, the projection-reader NATS settings and `MEMORY_KEY_DIRECTORY`.
The existing key directory needs mode 0700 and its permanent deletion markers.
As with rebuild, only `decrypt` is passed to the projection. It never creates or deletes keys.
The runner creates the `memory` checkpoint and tables before consuming saved events.
An empty installation can therefore serve `/api/memory/scopes` without any facts.
The [nightly scan](src/nightly-memory.ts) uses `@opencrane/memory-recorded-facts/memory-lineage`
to follow the revisions behind each fact. It reads metadata without opening
a key or starting a computer. See the [revision checks](../../libs/memory/recorded-facts/README.robot.md).
The scan checks the same `MEMORY_KEY_DIRECTORY` setting as this worker.
Without it, the scan logs `Nightly memory is off` once and finishes without reading
the memory checkpoint or writing events. With it, a missing or stale checkpoint
still fails the scan so the job can retry.

When `MEMORY_KEY_DIRECTORY` is absent, the worker logs
`Memory reads unavailable: MEMORY_KEY_DIRECTORY is not configured` once, then exits successfully.
Set the same directory setting on `apps/server` to enable memory reads. Without it, or
while a required read table is behind, routes return HTTP 503 with
`{status: "unavailable", reason: "memory_unavailable"}`. Invalid custody stops the worker
and logs the failure; restore the directory and deletion markers before restarting it.
`apps/server/test/memory/startup/memory-worker.test.ts` starts the real worker with disposable NATS,
PostgreSQL and OpenFGA, and checks fresh empty reads and missing configuration.

## Rebuild conversations offline

Stop conversation readers and workers, then run:

```sh
npm run replay -- conversations --confirm-conversations-stopped
```

Set `DATABASE_URL` and the projection-reader NATS settings above. The command takes
the `conversations` advisory lock and rebuilds the feed, metadata and participant
intervals through a fixed event position. It resets processed event ids and the
checkpoint and increases the generation. The normal worker refuses to start when
saved creations exist but the new metadata or interval tables are empty; it names
this command so an upgrade cannot silently miss old conversations.

Keep readers stopped until replay succeeds. A failure may leave only the successfully
rebuilt part; rerun after fixing it. Reapply any separately configured table grants
before restarting readers. `--verify` is refused; `--dry-run` only checks event history.
Replay never appends events or runs reactions.

## Rebuild memory offline

Stop memory readers and runners before this command, and keep them stopped until it succeeds:

```sh
npm run replay -- memory --confirm-memory-stopped
```

Set `DATABASE_URL`, the projection-reader NATS settings above and
`MEMORY_KEY_DIRECTORY`. The key directory must exist with mode 0700 and contain
its permanent deletion markers. The command replays the complete `EVENTS` stream
through ProjectionRunner under the `memory` advisory lock. It checks every saved
event and required key through a fixed event position before dropping any tables.
A failed check leaves rows, processed ids, checkpoint and generation unchanged.
It then drops and creates the
three memory tables, resets their processed ids/checkpoint and increases their
generation, then commits one event at a time through that checked position.
A storage failure during the second read can still leave a rebuilt prefix;
readers remain stopped and a rerun starts again. This offline command does not
preserve table grants; reapply any separately configured grants before restarting readers.
`--verify` is refused. `--dry-run` only checks complete event history; it does not
check keys or projected content. Replay never provisions/deletes keys or runs reactions.
The [projection contract](../../libs/projections/main/README.robot.md#memory-projection)
lists rows, indexes and focused integration proof. The server exposes scope and paged list/search reads.

## Rebuild OpenFGA offline

OpenFGA bindings are deployment configuration, so this switch has a clear
stop-the-world rule. Stop the server decision path, dispatcher and OpenFGA
workers and wait for in-flight handlers to finish. Leave NATS available; events
may continue to append. Set the same NATS reader settings, `SILO_ID`,
`OPENFGA_API_URL`, the current
`OPENFGA_STORE_ID` and, for verification, `OPENFGA_MODEL_ID`. Then run:

```sh
npm run replay -- openfga --verify --confirm-openfga-stopped
```

Without the confirmation flag the tool refuses to run. It creates an isolated
store and model, replays through the captured head and, with `--verify`, compares
the complete tuple set with the stopped incremental store. A gap, different
state or handler failure exits non-zero and deletes the new store. Each attempt uses
a preselected unique name, so a lost create response can still be cleaned up. The
run checks that exact name again after a short wait if the first cleanup check finds
nothing. If cleanup remains uncertain, the error prints the name and operator delete
command. No run deletes a store created by an earlier run automatically.

On success, install both printed ids in the server and worker configuration
before restarting them. Keep the previous store for a tested rollback window;
after the new binding is healthy, list retained rebuild stores and delete the selected
old store explicitly:

```sh
npm run replay -- openfga --list-stores
npm run replay -- openfga --delete-store <id>
```

Set `OPENFGA_API_URL`, `SILO_ID` and the active `OPENFGA_STORE_ID`. Listing prints each
rebuild store's id, name, creation time and whether it is active. Deletion refuses the
active store. Do not resume any process with one old id and one new id.

Run `npm test -- apps/ops libs/projections/main/test libs/authz/main/test` for the replay
contracts. Tests use real NATS, disposable PostgreSQL 17 databases and OpenFGA.
`PG_TEST_URL` is an admin URL; tests never use its selected database for content.
Fresh-install and multi-replica live qualification remain outstanding.

## Live workers

The worker, [pool setup](src/dispatcher/dispatcher-database.ts) and
[upgrade command](src/dispatcher/upgrade-handlers.ts) get the enabled reactions from
`dispatcherHandlerNames` in `@opencrane/handlers`. The [table workers](src/projector/README.md) and the
computer watcher use `isEventInputUnavailable` from [read recovery](../../libs/handlers/recovery/README.md)
for read failures.

`connectDispatcherDb` uses two pools for the jobs database. The transaction pool
allows one connection per enabled handler (`handlerWorkerConcurrency`) and one for
the lasting dispatcher lock. The query pool has four connections for queue fetches,
completion, maintenance and nightly schedules. Busy reactions cannot take those
connections, and empty polls cannot open one connection for every worker slot.
Optional handlers count before startup; a refused optional setup can leave unused
capacity. Shutdown closes both pools and reports their failures together.
Other worker pools use the two-connection default. Every connection acquisition
still has a one-second timeout. No polling interval or attempt timeout changes.
`test/workers/database/worker-pool.test.ts` starts the production worker against real PostgreSQL,
holds a transaction for every configured reaction slot and then fetches from a queue.
It also fills the transaction pool completely and checks that queue queries still work.
With all 18 handlers, dispatch uses at most 27 connections: 19 for reactions and its
lasting lock, four for queue queries and two each for content and Memory reads.
`test/workers/database/connection-budget.test.ts` checks the combined packaged service budget.
The package has nine projection workers, one extra routine leadership pool, five
server pools, one model pool and an OpenFGA pool with at most 30 connections.
Together with four backup/check connections, the bound is 93. PostgreSQL allows
100 connections, with three reserved for superusers. Worker and OpenFGA updates
replace their old Pods before starting new ones, so an update cannot double these pools.

The `create-assistant` reaction reads the assistant choice from `member.joined`.
`personalAssistant: none` skips creation. `provision` and older joins without the
field retain the existing stable personal assistant id. The reaction checks the
member stream first and skips a late join delivery after `member.removed`.
Bootstrap also checks that the owner is still a member before creating an
assistant. Computer claims still follow `assistant.created`.
`test/onboarding/assistant-choice.test.ts` uses real NATS and PostgreSQL to check repeats,
restart and SIGKILL after creation before the delivery can acknowledge completion.

`npm run worker -w apps/ops -- members`, `-- mcp-catalogue` and `-- computers` run the
projections continuously with projection-reader NATS credentials and `DATABASE_URL`.
The `mcp-catalogue` worker also builds the
[profile index](../../libs/projections/connections/profiles/README.robot.md).
It creates the table with
the shared setup lock and catches up its own checkpoint before starting another pass.

`createLiveProjectionRunner` wraps only reads from the event log. If the store is
temporarily unavailable, a worker can retry reading the latest position. Once it
has that position it keeps it fixed. If a read times out or the store becomes
unavailable, the worker resumes at the next undelivered position. This preserves
pending reply text and lets the same history check finish. Each wait for an event
still has a one-second limit. The [shared policy](../../libs/handlers/main/README.robot.md)
allows four further attempts per interrupted read. Shutdown cancels the wait
for the latest position, the next event or the next attempt.
Check the worker log for retries, recovery or exhaustion. The dispatcher's local
status file does not collect these workers' logs. Gaps, malformed data, failed
writes and exhaustion stop the worker. A retry never runs a transaction again.
Manual replay and any budget rebuild during startup keep their original error handling.

`test/replay/projection-reader.test.ts` checks the read boundary and cancellation.
`test/replay/projection-worker-interruption.test.ts` uses PGlite to compare member changes
and the saved position with a full rebuild and to check rollback on a failed write.

`-- dispatcher` runs durable dispatch, OpenFGA and the lifecycle reactions. It uses
dispatcher NATS credentials for delivery and `COMMAND_NATS_*` credentials for the
single conditional appends made by reactions. `KUBECONFIG`, `KUBE_NAMESPACE`,
`TOKEN_SIGNING_KEY_FILE` and `TOKEN_ISSUER` are required; the signing key is read by
path and token values never enter events. The worker registers `lifecycleHandlers`
and starts `watchComputers` from `@opencrane/computers-lifecycle/watch`. The watcher reads events
in order and checks activity before pausing a computer.
`COMPUTER_IDLE_MS` defaults to 15 minutes.
A new member's personal computer stays awake for up to an hour from joining.
Survey and persona saves do not move that deadline. The member's first ordinary chat message
ends the extra time on their personal computer. Personal, shared assistant and people-only
conversations all count. The ordinary idle rule still applies to the computer handling a turn.
Run one active lifecycle reconciler per silo. Commands append intent before any
Kubernetes effect; restart retries claims, modes and credential delivery from events.
The Kubernetes identity can create/get claims, get/patch/update Sandboxes, get
PVCs and checked templates, get and list Pods, exec in Pods and POST the Pod proxy
subresource in its namespace.
It cannot read Secrets, delete Sandboxes, write PVCs or change templates or pools. Install `node infra/dev-stack/computer-admission.mjs <NAMESPACE>` before claims: fail-closed CEL policies pin the computer image and
security fields and restrict worker Sandbox writes to mode changes, claim ownership repair and the suspended-template update described below.
Kubernetes RBAC has no field-level patch permission or operating-mode subresource.
The policies cover all Pods in the dedicated computer namespace without a bypassable
label selector; install service workloads elsewhere.

One `kubectl get` reads the named Sandbox, SandboxClaim and Pod. These are separate
API reads. A missing Sandbox or claim still triggers repair. A missing Pod during
startup means the worker must wait. It checks the Pod name used for credential
delivery and the Sandbox owner UID. Both the Sandbox and Pod must report Ready,
with neither being deleted. Keep a terminating Pod's UID until it disappears so a
resume can still recognise the previous Pod.

The worker skips the server-side restart simulation only for a Ready computer
when it has already confirmed Running, the Sandbox still requests Running, the
same Pod UID is saved in the Ready event and both resources are ready. Keep
`outdated` absent in that case. The template may still have changed, but the
worker keeps a running Pod until suspension. Check admission on startup, claim,
resume, a missing or changed Pod, a mode change and before upgrades. Every real
write still goes through cluster admission. Credential renewal and the timing of
identity checks stay the same.

The required credential sink uses authenticated Pod exec as root to run
`/app/src/install-credential.ts`. It sends the token only on standard input.
Both the worker and server pass the issuer's public JWK as `verifier` through this
adapter. The installer checks the signature, then saves the key and computer
identity beside the hash and expiry under root-owned `/run/executor/credentials`.
It never saves the credential value. Ready follows successful
delivery. The reconciler refreshes before expiry and can recover after it expires.
The new computer image must precede the worker and server deployment. No token
value enters an event, process argument, reply or PVC.

P2-4 now uses the shared `computerCredentials(store, tokens, silo)` check in
[libs/auth](../../libs/auth/computers/src/credentials.ts), moved from this app so both workers
and model admission use one credential scheme. The decision process reads only
public verification keys. It checks signature, strict expiry, assistant, current
computer id/generation/token id and a matching Ready event before reservation.
A turn binds to that computer grant and its actual Codex thread (`session-id`), conversation and requester; resume
and loss revoke old grants. The model decision also checks the active turn,
personal assistant ownership and live requester membership. `-- budgets` projects
spending. Set `BUDGET_SETTLEMENT_URL` to the [Budget listener](../budget/README.robot.md)
to enable settlement. A missing or blank address leaves this handler off.
The [gateway tests](../../tests/integration/models/gateway/test/gateway.test.ts) exercise actual lifecycle
tokens and prove refusals leave the budget stream unchanged.
Run `LIFECYCLE_K3D=1 PG_TEST_URL=... nice -n 10 npm test -- apps/ops/test/lifecycle-k3d.test.ts`
for admission, ephemeral delivery, crash recovery, races, readiness and Pod/PVC loss.
Fresh-install browser and Codex-thread recovery qualification remains NOT RUN.
Provision NATS first. The processes fail on dependency errors; SIGINT/SIGTERM stops
readers, drains handler work and closes connections. The [local dev stack](../../infra/dev-stack/README.md)
supplies these settings and qualifies the processes together on real services.

`npm run worker -w apps/ops -- conversations` runs the conversation
feed and the [child request index](../../libs/projections/conversations/children/README.robot.md).
The server reads the child request
table without database write rights and retries when the worker is catching up.
`ProjectionRunner.rebuild(conversations)` rebuilds the feed with readers
and the runner stopped; it increments the generation so reconnecting browsers
reload. No chat reaction runs during replay. Bridge delivery reads durable posted
messages, invokes the existing resume command, and waits for Ready before issuing
a turn. The idle timer accounts for pending messages and recent conversation
activity. Only human posts enter the waiting-turn set; system and agent posts
cannot leave a computer permanently busy. Pod-proxy GET permission permits the
server's inbound bridge WebSocket.

`npm run worker -w apps/ops -- files` runs the conversation files projection.

Server-owned `computer.turn_started` and `computer.turn_closed` events share the
computer stream with suspension. A live turn prevents suspension; competing
start/suspend commands use that stream's conditional append. An unexecuted message
whose delivery loses to suspension is delivered again after wake.

## Inspect failed jobs

Set `DATABASE_URL` to the dispatcher's queue database. Run `npm run ops -- jobs`
to list failed originals. To cancel a failed original deliberately, run
`npm run ops -- jobs --cancel <id>` with the UUID from the report.
The [job contract](../../libs/handlers/jobs/README.robot.md) describes both
responses. Cancellation releases later work on the same stream. The operator
must check the cause of the failure before deciding whether to retry or cancel.

## Handler subscription upgrade

This command updates the saved list of enabled handlers and the event types they
receive. It keeps the events, queues and receipts (the saved notes that a handler
has already finished an event).

1. Preview the plan with `npm run ops -- upgrade-handlers --dry-run`.
   Dry-run takes no lock and can run while a changed dispatcher waits. It checks
   unfinished jobs when subscriptions changed and lists failed originals. If a changed
   list has unfinished jobs, drain them using the previous release before another preview.
   An unchanged list can restart its workers while jobs are queued or retrying.
2. Stop `apps/server`, computers, the model gateway and other clients that request
   decisions or append events. Leave NATS, PostgreSQL, OpenFGA and model/budget
   decision services available while the previous release drains jobs and the
   events those reactions append. The dispatcher does not suspend computers while
   it waits on changed subscriptions; the operator stops them here.
3. After unfinished jobs finish, stop all dispatchers, workers and decision services.
   Close every other connection to the handlers database, including idle operator
   clients. The command refuses a held dispatcher lock or another database session,
   including logical replication workers and unknown or null backend types.
   Only the [named safe maintenance processes](../../libs/handlers/main/README.robot.md#recovery-and-subscription-changes)
   are ignored.
   Failed originals are reported and retained; they do not block the upgrade.
4. Install the new release. Set `DATABASE_URL`, `SILO_ID` and the NATS projection
   reader settings listed above. Match the dispatcher's `BUDGET_SETTLEMENT_URL`
   for `settle-budget` and `GATEWAY_MAINTENANCE_URL` for `dream-memory`.
   `update-members` is excluded
   because the separate members runner updates those tables.
5. Apply the checked plan with writers and workers stopped:

   ```sh
   npm run ops -- upgrade-handlers --dry-run
   npm run ops -- upgrade-handlers --confirm-writers-stopped
   ```

6. Restart model/budget decision services, then the dispatcher and workers. Keep
   clients stopped while historical jobs run. Reactions may append further events.
   Check failed jobs and permissions before restarting clients and event writers.

The JSON report contains `manifestChanged`, which is true even when only subscription
order changed. It also contains `plan`, with changed handlers, added/removed types and
matching event counts, and `failedJobs`, with original job ids, names and streams.

When the local stack sets `DEV_DISPATCHER_READY_FILE`, the dispatcher writes its PID
there after opening its event consumer. It writes nothing while a changed subscription
list leaves it waiting for maintenance. The worker removes the marker when dispatch
fails, before waiting for the PostgreSQL unlock. It also removes the marker on
shutdown before waiting for a slow cleanup task.
The running worker retries interrupted pulls and uncertain acknowledgements on
the existing durable consumer. The computer watcher resumes a timed-out read
from its last applied position. An observed gap stops the worker. The
[handlers contract](../../libs/handlers/main/README.robot.md) defines the retry budget.
If it runs out, the worker logs the cause, removes readiness and exits with code 1.
The structured logs record each retry and its outcome.
When the local stack sets `DEV_JETSTREAM_RECOVERY_FILE`, it also records the last
retry, recovery or exhaustion for each affected operation for `status.sh`.

Dry-run changes nothing. The upgrade queues only new pairs through the saved
dispatcher checkpoint. The durable consumer handles later events after restart.
It never runs a reaction or publishes an event. The preview scans removed types to
count their saved events; applying a removal queues no work and skips that scan.
Changes to order alone also skip history. Old queues and receipts are retained.

The scan saves jobs and progress in chunks of at most 256 events. It logs events
scanned and jobs queued. Transient read timeouts retry with back-off. After a crash,
the same release resumes after the last committed sequence. Jobs remain parked
until the final transaction changes the manifest and makes them available. The
checkpoint stays unchanged. A successful rerun adds nothing. Do not delete receipts,
the progress row or queues, or reset the consumer during an unfinished upgrade.
The confirmation flag records the operator's check that NATS writers are stopped;
the database lock, sessions and unfinished jobs are checked by the command.

### Failed jobs

`npm run ops -- jobs` lists failed original jobs, including their ids, handler
names, streams, retry counts and stored error output. It needs only `DATABASE_URL`.
Failures still hold later jobs on the same stream. `runtime.replay` retries an
original after its cause is repaired.

`npm run ops -- jobs --cancel <id>` deliberately cancels one failed original.
It refuses a missing id, a diagnostic copy or a job that is not failed. It keeps
receipts and records the cancellation. Later jobs on that stream can then run.
The cancelled reaction will not run unless it is queued again separately. This
is an operator decision, not an automatic response to failure.

## Model grant upgrade

With decision services and event writers stopped, use the silo's NATS command
connection environment (`NATS_URL`, TLS files, `NATS_NKEY_SEED_FILE`) and `SILO_ID`:

```sh
npm run migrate:model-grants -w apps/ops
```

This restartable migration reads existing members and assistants from
events and appends missing initial model grants. Removed members are skipped;
recorded grants and revocations are preserved. Each grant command does one
conditional append. An append conflict or outage fails the run; rerunning safely
continues. No SQL or OpenFGA state is written by this command.

The dev stack runs this command on every `up.sh` and `up.sh --fresh`, after
NATS provisioning and before decision startup. Repeated startup first stops
the server, dispatcher and model services so writers cannot race the migration.
For silos upgrading from the membership-only model, rebuild OpenFGA with the
updated model and run the handler subscription upgrade command to enable `seed-model-grants` before startup. Reactions then cover new
members and assistants. The journey checks existing members/assistants have
model grant history (including preserved revocations), and waits for new member
and assistant grants in OpenFGA before chat.
The real-gateway regression suite in `tests/integration/models/gateway/test/gateway.test.ts` covers
fresh events, a later member, upgrade/replay and preserved revocations. A live
fresh dev-stack journey remains unqualified.

## Budget upgrade

The budget decision process repairs an existing stream with no installation
default paying group at startup under its leadership lease. It appends one
`budget.ceiling_set` with the current global daily/monthly ceilings and the
configured `DEFAULT_PAYING_GROUP_ID` (default `installation-default`). Scoped
ceilings and existing defaults are preserved. With budget writers stopped, the
same idempotent migration can run separately with command NATS credentials:

```sh
npm run migrate:budget-default -w apps/ops
```

Set `SILO_ID` and optionally `DEFAULT_PAYING_GROUP_ID`. The dev stack's `up.sh`
runs it before decision startup. Fresh empty streams are seeded by the actor.

The budget projection worker checks version 2 before resuming its checkpoint.
Older projections rebuild from event envelopes, restoring paying-group bindings
for both pending and settled reservations. It uses the same shadow replay and
atomic replacement as `npm run replay -- budgets`. Failed replay retains the
live rows, checkpoint and version so startup can retry. A changed rebuild bumps
the generation; repeat startup and an equal verified replay leave it unchanged.
Use `--verify` after upgrade to compare totals; it refuses mismatched legacy rows
without repairing them. Replay uses reader credentials and publishes no events.

## Idle polling

The computer watcher reads the whole event log once after restart, then reads only
events after its last processed position. It keeps computer history and conversation
activity in memory. These copies can be rebuilt from events.

A successful mode patch is remembered by the Kubernetes client. The same mode is
not patched again; a failed change waits before retrying. Each computer retries after
1, 2, 4, 8, 16, 32 and then 60 seconds. A successful check clears that delay. Each
failed attempt logs the computer name and the wait time. Other computers keep running. A reported suspension or a new claim
or loss event clears the remembered mode so outside changes cannot stop recovery.

Ready computers check Pod identity and renew credentials at most every 30 seconds
while the event log is unchanged. New events trigger a check on the next 250 ms
poll. Suspended computers check for outside mode changes every 60 seconds and
restore suspension when needed. Lost and retired computers wait for another
lifecycle event. Claims and resumes are checked every 250 ms until ready, unless a failed change
requires a longer wait.

`resumeComputer` accepts an optional expected computer id and generation for
routine wake. It checks both before saving a resume and before returning a
computer pass. A replacement cannot inherit the old request.
Routine wake also passes its cancellation signal and absolute deadline. The
resume history, conditional append and pass issuance all stop at that bound.
Cancellation after a history read is checked before saving a resume or issuing
a pass.

Idle checks run at most once every 30 seconds, including during Kubernetes retries.
They read any new events after the Pod check so a newly posted message prevents
suspension. A pending message prevents suspension until a completed or failed turn
is recorded.

## Computer image updates

Before changing the mode, the worker asks whether a Running patch would pass admission.
A denied server-side dry-run means that the installed policy refuses the old template.
The worker reads `SandboxTemplate/computer` from the cluster at upgrade time. It does
not cache a template file or infer drift from that file.

A Running computer keeps its Pod until its next committed suspension. Only the
current computer generation's open turns prevent suspension or upgrade. An older
turn that never closed cannot block a newly claimed generation.

The worker updates a suspended Sandbox in place. It checks its computer and
assistant labels, the named home PVC's labels and Sandbox owner, and the absence
of a Pod. The update carries the resource version from the read and changes only
`spec.podTemplate`. It copies the checked template with that computer's identity
labels and `home-<computer>` PVC volume. Every other field stays unchanged.

One narrow worker admission rule requires the controller's current-generation
`Suspended=True`, `PodTerminated` report. It requires the exact checked Pod template,
unchanged Pod metadata, unchanged Sandbox labels, owners, annotations and finalisers,
and unchanged other spec fields. It refuses a simultaneous resume or ownership change.
A worker may suspend an old template without changing it; it may resume only a checked
one. Kubernetes RBAC gives it no Sandbox delete or PVC write permission.

Each reconciliation attempts at most one template update, then reads again on the
next pass. Computers run independently, with one active check per computer. A slow
upgrade cannot hold up another resume. A new lifecycle event skips that computer's
previous retry delay; successful work clears the delay.

Run live tests only after `infra/dev-stack/claim.sh` returns a secondary id. Set
`DEV_STACK_ID` to that id, 1 or 2. Tests verify the recorded worktree before using
`opencrane-dev-<id>`. They refuse an occupied namespace and only remove that slot's
three named admission policies. Use disposable PostgreSQL through `PG_TEST_URL`.
The image test builds and pushes a second digest under a slot-specific tag in the
local registry. It proves that v1.0.4 resumes from the updated template, with the
same Sandbox UID, same PVC UID, a new Pod UID and a saved home file.

The dispatcher registers `seed-provider-default` for provider verification and model selections. It records the first verified connection once the chat model is enabled, using current Owner/Admin authority. Redelivery retains any recorded default or pause. Restart the dispatcher with the updated subscriptions; provider replay runs no reaction.

New owners need `member.ownership_confirmed`: see the [ownership contract](../../docs/api/ownership.md).

## Destination policy table

The `members` worker also initialises and runs `egressPolicy`. It copies saved
rules and revocations only; it opens no connection to a destination. Rebuilding this
projection uses `ProjectionRunner.rebuild(egressPolicy)` offline with readers/workers
stopped. The replay CLI does not yet select this table.

## Private survey keys and progress

The `members` worker also runs `personalSettings`. The dispatcher loads
`personalKeyHandler` from [Onboarding keys](../../libs/secrets/onboarding/README.robot.md#registration-and-replay).
It enables `prepare-personal-key` only with `PERSONAL_KEY_DIRECTORY`, a server-only
secret-store directory separate from memory keys. It reuses `conversationKeys`
with the identity `personal:<memberId>`. Events and computers never receive keys.
Duplicate delivery retains the same key. Current membership is checked from events
before old joins/bootstrap records prepare custody, including `personalAssistant: none`.
The reaction appends nothing and provisions no assistant. Enable/backfill its two
subscriptions through the existing handler upgrade procedure. The package leaves this
reaction disabled and the server prepares the key when it first saves an answer.
Replaying a join for an active member can recreate a missing key. The new key
cannot open answers saved with the old one. The packaged server refuses a missing
key once an answer has used it. Offline survey replay uses ProjectionRunner with
reactions off.

Ops imports `welcomeCompletionHandler` and `recoverWelcomeCompletion` from
[`@opencrane/agents-personal-onboarding-completion/welcome-recovery`](../../libs/agents/personal/onboarding/README.robot.md).
`complete-welcome` subscribes to `onboarding.welcome_answer_recorded`. It reads
personal history with a ten-second limit before the two-second access check.
That check watches the member stream and the exact assigned assistant stream.
The system command uses a stable id from the saved final answer. It makes one
conditional append of `onboarding.completed`. Duplicate deliveries and a lost
append reply read the original completion. A survey restart or membership
removal before completion leaves the old answer unfinished. Before queue workers
start, the dispatcher scans a fixed event position in 256-event chunks. It keeps
the latest unfinished answer for each personal stream, restores missing jobs and
retries failed originals with a fresh retry allowance. Failed originals keep
their ids and stream order. A saved completion clears the pending answer. The
scan also retries failed originals whose completion was already saved, so their
queue receipt can finish. An unavailable event store fails startup; the next
restart scans again. Handler upgrade can add jobs for already saved answers.
Projection replay does not run the handler.

Local source evidence: the tests first failed on 11 October 2026 at `1f55453e`.
Focused tests use disposable NATS/PostgreSQL and retained private key files.
Fresh-install survey journeys and customer secret-store qualification are NOT RUN.

Source receipt, 11 October 2026: branch `work/p4-18-pr3`, base `1a9b578d`,
test-first commit `1f55453e`; local worktree, disposable services, no fresh install.
PASS: clean npm ci, lint, typecheck, check:events (115 types), Knip and lint:changelog.
PASS: eight focused/regression files, 593 tests on each of two final-source runs,
with PostgreSQL/NATS and `nice -n 10`.
Logs: `/tmp/p4-18-pr3-exact-tests-{1,2}.log`, `/tmp/p4-18-pr3-lint-final.log`,
`/tmp/p4-18-pr3-typecheck-final.log` on the builder host.
The root test suite was not run. CI and live qualification remain separate gates.

Memory catch-up and offline replay now read tombstones and historical dependency links
through a fixed event position before preparing any text. Hidden facts are not decrypted.
This includes replay with keys still present, so pending physical cleanup cannot reveal
old text during rebuild. HTTP forget supports person, group and assistant-notes scopes.

## Verified memory key cleanup

The dispatcher registers `cleanup-memory` when `MEMORY_KEY_DIRECTORY` is set.
Import `memoryCleanupHandler` from `@opencrane/memory-cleanup/memory-cleanup` and
`recoverMemoryCleanup` from
[`@opencrane/memory-cleanup/cleanup-recovery`](../../libs/memory/cleanup/README.robot.md#cleanup-after-a-change).
Ops supplies the job queue, keys and separate content connection.
Its `memory.forgotten` and `memory.corrected` subscriptions accept version-1 changes.
Apply the normal handler subscription upgrade before restarting an existing dispatcher.
The separate memory worker must catch up before completion can be recorded.

The reaction checks the saved target, follows all historical dependencies and destroys
committed revision keys plus each fact's one next-revision candidate. It installs permanent
empty markers and removes pending copies in batches of 16. Missing committed custody fails;
it is not evidence of erasure. It verifies caught-up rows contain no searchable text,
search vectors or encrypted values before one conditional `memory.cleanup_recorded` append.
Duplicate delivery and lost replies use saved completion without decrypting old text.
A failed verification or append leaves the fact hidden and the job available for retry.
When retries run out, the dead-letter copy records `unavailable` with the fixed
`retry_exhausted` code and logs only change, scope and original job ids. The failed
original stays in place. On dispatcher restart, recovery retries that same job in its
original order, with the normal retry allowance restored. An operator can also use
`replay('cleanup-memory', originalJobId)` to retry it after repair. Completion is terminal for the change; unavailable is not.
Before workers start, the dispatcher scans saved events in groups of 256 through its
checkpoint and restores missing cleanup jobs for all three scopes. It skips legacy
tombstones and does not create new jobs for completed changes. A retained failed original
with no saved result gets an unavailable result and the same safe alert, even when its diagnostic copy
has exhausted its own retries. Recovery then retries the failed original in place,
including when its completion was saved before the queue commit failed. The handler
reuses that completion and finishes its queue receipt without deleting keys again.
A repeated scan records no second result and adds no duplicate job. This scan does not
use keys, the projection or models.
No model endpoint is used. Offline replay still runs no reaction and changes no keys.

HTTP forget and status use current scope rights in `apps/server`.
`test/memory/memory-cleanup.test.ts` uses real NATS/PostgreSQL and the handler queue. It covers
key/index/append failure, duplicate delivery, a lost completion reply, replay without
hidden decryption and completion evidence surviving loss of the job tables.
The test also covers lost reporting after all diagnostic retries and a completed
change with a retained failed original. All these cases run for person, group and
assistant-notes scopes. `apps/server/test/memory.test.ts` also sends authorised HTTP
forget requests through the real queued cleanup worker. It checks revision and candidate
key destruction, forgotten status, exhausted cleanup and hidden facts after rebuild.
A fresh-install HTTP journey is NOT RUN.

## Nightly memory intent worker

Part of #99, P4-17 PR 2. The dispatcher starts native scheduling only after its
subscription manifest is accepted and event workers are registered. The trigger
keeps its queue in the jobs database and runs in the dispatcher process. It also queues
a startup scan. Candidate bindings and the memory checkpoint are read through
`CONTENT_DATABASE_URL`, using the existing read role. Missing or lagging checkpoints
fail the scan and retain trigger recovery; they never mean an empty or clean scope.
Scans require the memory checkpoint to reach a fixed event position, then page
100 binding rows at a time. Each scope history has its own ten-second deadline.
Bindings begin on the next UTC night. Clean and disabled scopes append nothing.
Each dirty night gets one conditional scope append, using SHA-256 keys from
silo, scope, date, last fact-change position, selected revisions and reviewed position.
Same-night input changes cannot claim another attempt. The scanner and status read
share one TypeScript selection rule. Forgotten and dependent hidden facts are excluded.
Up to 32 oldest eligible references fit as whole escaped blocks within 16 KiB.
The first fact that does not fit stops the prefix; there is no backfill.
Due unpinned expiry contributes metadata only. Due pins are excluded.
The scanner uses `memoryReferences` at `intendedAt` to exclude ordinary inputs whose
historical dependencies have expired. It checks metadata without opening keys.
`shouldReplaceMemoryRevision` keeps the first equal revision in the scanner,
projection and reference checker, including that write's expiry and position.
Reviews compare expiry against the reviewed run's `intendedAt`, not its later
`selectedAt`. Expiry after the intended boundary stays due for a later night.
A `no_changes` record reviews its exact input revisions and the last fact-change
position. Omitted and newer revisions stay dirty. A forgotten-only change records
`no_changes` once; cleanup records do not make it dirty.
After downtime, startup checks the latest elapsed boundary. Failed queued triggers
are retained without an expiry and recovered before the new scan. Each keeps its
original UTC night, even after retries are exhausted or the dispatcher restarts.
A trigger is removed only after every scope has been checked successfully.
Selection reads the current clock after preparing each scope. Reading history
cannot extend the original fifteen-minute window. An unresolved `due` record,
`qualification_blocked` intent or prepared root skips a later night as overlap.
No model, tool, computer or budget port is available to the scan.
Each new receipt saves a random 128-bit public reference and its scope kind.
Preflight results retain that reference. The deterministic night and event ids
remain in the private event stream for idempotency, never in organisation replies.

Tests: `apps/ops/test/memory/maintenance/nightly-memory.test.ts` uses real PostgreSQL and NATS,
including two child processes. `test/workers/dispatch/worker-reactions.test.ts` runs the wired callback
with separate jobs/content databases and a read-only content role. It checks refused,
missed and no_changes results, duplicates, restart, unavailable checkpoints and retained
trigger recovery. Live dreaming and fresh-install qualification remain NOT RUN.

The recovery test holds failed-job deletion until its first queue read. This makes
the saved result visible while the original failed job still exists. It then waits
for that exact job to disappear and checks there is one missed result for the
original night. Seeing the event alone does not mean queue cleanup has finished.

## Nightly preparation

With `GATEWAY_MAINTENANCE_URL`, `dream-memory` sends only a saved scope and night
identifier to Agent Gateway's private preparation listener. It ignores server results and
retries unavailable preparation. It sends no memory text.
The worker registers `memoryPrepareHandler` from `libs/handlers` so the same
HTTP preparation path is used by the server admission test.

### Nightly recovery test evidence

24–25 October 2026, part of #576. `recoverNightly` in
[`libs/handlers/queue/src/queue.ts`](../../libs/handlers/queue/src/queue.ts) waits for the scan
before deleting the failed job. The scan saves `memory.maintenance_recorded` first.
The old test waited only for that event, then read the job table too early.
Each case has its own databases and NATS server, so this is not a job left by another case.

Test commit `1178294c8` holds deletion until the test first reads the queue. Both
checkpoint cases then FAIL as expected: one result is saved but the failed job remains.
The fix waits for that exact job to disappear. It still checks one missed result for
the original night. It changes no product code, sleep or timeout.

Environment: Node 22.23.3, dependencies installed with `npm ci`, disposable
PostgreSQL 17.6-alpine on port 35536 and a separate NATS fixture for each case.
This was not a fresh silo installation. The PostgreSQL container was removed with
its volume after the tests. The NATS and Lychee tools use the requested shared symlinks.

Runs 1–16 used source `7f36f74cf`; runs 17–30 used source `bffb63e88`.
The only intervening change adds the query's result type to satisfy lint.
It has no runtime effect. The final source also passed the ops package typecheck.

Every test process ran under `nice -n 10` with `--maxWorkers=1` and `PG_TEST_URL`
pointing to the disposable database. Target runs were sequential. A second process
repeated `apps/ops/test/memory/maintenance/nightly-memory.test.ts` alongside them; all 22 companion runs
PASS with 14/14 tests each. No test run was retried. Local logs and JSON reports are
in `/tmp/ci-flakes-12-repeat/`, named `recovery-<run>` and `load-<run>`.

The target command was:

```sh
nice -n 10 node node_modules/vitest/vitest.mjs run \
  apps/ops/test/workers/dispatch/worker-reactions.test.ts --maxWorkers=1
```

Expected for every target run: all eight tests pass, including both checkpoint cases,
with one original-night result and no retained failed job after recovery.

| Run | Result | Tests passed | Seconds |
| --- | --- | --- | --- |
| 1 | PASS | 8/8 | 57.48 |
| 2 | PASS | 8/8 | 62.32 |
| 3 | PASS | 8/8 | 60.38 |
| 4 | PASS | 8/8 | 60.80 |
| 5 | PASS | 8/8 | 62.66 |
| 6 | PASS | 8/8 | 71.86 |
| 7 | PASS | 8/8 | 69.98 |
| 8 | PASS | 8/8 | 77.02 |
| 9 | PASS | 8/8 | 72.46 |
| 10 | PASS | 8/8 | 63.13 |
| 11 | PASS | 8/8 | 93.08 |
| 12 | PASS | 8/8 | 75.55 |
| 13 | PASS | 8/8 | 80.94 |
| 14 | PASS | 8/8 | 96.84 |
| 15 | PASS | 8/8 | 74.19 |
| 16 | PASS | 8/8 | 63.08 |
| 17 | PASS | 8/8 | 73.55 |
| 18 | PASS | 8/8 | 75.78 |
| 19 | PASS | 8/8 | 73.61 |
| 20 | PASS | 8/8 | 59.74 |
| 21 | PASS | 8/8 | 48.42 |
| 22 | PASS | 8/8 | 47.62 |
| 23 | PASS | 8/8 | 41.31 |
| 24 | PASS | 8/8 | 41.18 |
| 25 | PASS | 8/8 | 38.94 |
| 26 | PASS | 8/8 | 36.59 |
| 27 | PASS | 8/8 | 38.64 |
| 28 | PASS | 8/8 | 37.16 |
| 29 | PASS | 8/8 | 37.38 |
| 30 | PASS | 8/8 | 37.80 |

Other checks:

| Check | Result |
| --- | --- |
| Initial full changed test file | PASS, 8/8 |
| Event security rules | PASS, 438/438 |
| Full lint | PASS after adding the query result type; initial run FAIL |
| Full typecheck | PASS |
| Final ops typecheck | PASS |
| Event catalogue | PASS, 153 event types |
| Knip | PASS |
| Changelog lint | PASS |
| Full root test suite and fresh-install journeys | NOT RUN; outside this test-only change |

## Departure cleanup

[The dispatcher](src/departure-cleanup.ts) subscribes `cleanup-departure` to
`member.removed`. [People](../../libs/people/main/README.robot.md#departure-cleanup)
verifies the saved removal and its `reviewRevision`. Historical unreviewed removals
append nothing. Ops selects group and assistant changes and checks completion.
People identifies grants to revoke and checks the member position before each
cleanup append. A single ten-second deadline covers the departure history reads
and conditional cleanup appends. The team, assistant and grant streams together
must fit within 10,000 events and the inventory's existing resource limits.
A behind, missing or rebuilding index, failed read or failed append leaves the job
unfinished. Each command id hashes the silo, removal id, operation, stream and resource.
The event time comes from an injectable clock.

Groups lose only the removed member. Direct and personal-assistant grants are revoked;
personal assistants become inactive. [Computers](../../libs/computers/lifecycle/README.robot.md#departure)
reads only the exact `computer-<assistantId>` streams for those personal assistants.
The initial reads have a combined limit of 10,000 events.
`suspendComputer` separately checks the ready state and open turns before suspension.
Claimed/resumed or busy computers fail with a safe error and use existing job retries.
Suspended, lost and retired computers need no suspension. For a lost computer, cleanup
conditionally saves another `computer.lost` with a deterministic removal-based id.
This advances the exact computer stream so a claim paused after reading membership
cannot append after completion. If the claim appends first, cleanup's append conflicts
and completion waits for a retry. The completion's computer section includes the saved
loss confirmation. Retries reuse it. The loss reaction also checks the personal owner's
removal before claiming. Cleanup makes no Kubernetes call.
Group grants, shared assistants and computers, connections and other members are untouched.
Existing OpenFGA handlers apply the saved changes. The worker checks their `applied`
receipts, including changes saved in earlier attempts, before recording completion.
`member.departure_cleanup_completed` uses a deterministic silo/removal id and a
conditional memberaudit append after checking the member position again. Its bounded
sections contain saved cleanup event ids, with at most 100 per section. A retry returns
without writing if that completion is already saved. No subscription or retry setting changes.
[Server](../server/src/members/directory/role-routes.ts) reads the matching removal status
through [People](../../libs/people/main/README.robot.md#roles-and-removal).
The [handler upgrade procedure](#handler-subscription-upgrade) enables the new pair.
Read-table rebuild runs no reactions.

`test/people/departure-cleanup.test.ts` uses real disposable NATS, PostgreSQL and OpenFGA.
It covers current resources, retries, incomplete inventory, legacy removal, rebuild,
idle/busy computer states, missing permission receipts, completion and the upgrade dry-run.
The welcome case runs the real grant and cleanup handlers. It checks saved revocations,
OpenFGA receipts and denied access for all four welcome-created grants, including the
member and personal assistant Memory read grants.
It pauses a real NATS claim before append, completes removal cleanup, then releases the
claim and checks that no new claim was saved. It also checks loss confirmation retries.
Rejoin coverage keeps the new assistant, computer and grants unchanged. It does not
qualify live private-history isolation after return. Run with `PG_TEST_URL` and `nice -n 10 npm test --
apps/ops/test/people/departure-cleanup.test.ts --maxWorkers=2` from the root.
Fresh-install departure and return qualification: NOT RUN.

## Durable spending stop jobs

The dispatcher always registers `stop-budget-turns` from `libs/models`.
The dispatcher passes its content database to the handler. The handler reads the
conversations checkpoint and conversation list there, while its job database keeps
job progress. It uses exact saved histories; missing or delayed projection data fails the job for retry. Deployments
must upgrade dispatcher subscriptions using the existing handler upgrade command.
Conversation rebuild still requires readers and workers to be stopped.
Bridge delivery ordering is separate follow-up work.

## Personal MCP stop

`MCP_KUBE_NAMESPACE` enables `stop-mcp-instance` in both the dispatcher manifest and
the worker. The worker gives [the Tools stop handler](../../libs/tools/instances/main/src/mcp-stop.ts)
a workload client. The handler passes the saved run and stop ID to `McpKubernetes` from
`@opencrane/isolation-workloads-kubernetes/mcp`. The worker supplies the
[command](src/worker/mcp-kubectl.ts), which runs `kubectl` with `KUBECONFIG`.
Changing the manifest needs the existing stopped handler upgrade procedure.
Rebuilds never run this reaction. Wake, apply and release remain unavailable.
Namespace admission, RBAC, NetworkPolicy and quota are later work.

The future wake worker must create one StatefulSet per run, with replicas 0 or 1, named
`mcp-<first 32 hex of instanceId>-<runGeneration>`. Its labels are
`opencrane.ai/mcp-instance` (first 32 hex) and `opencrane.ai/mcp-run` (decimal run).
Annotations `opencrane.ai/mcp-instance` and `opencrane.ai/mcp-spec` hold the full instance
id and workloadSpecDigest. The Pod's controller reference must name that StatefulSet's UID.

The handler reads silo-checked history within ten seconds and folds the saved run.
Only a matching saved stop in stopping phase with a recorded Pod UID may act.
One merge patch includes UID and resourceVersion, sets replicas to zero and writes
`opencrane.ai/mcp-stop` as the JSON pair `[stopEventId, statefulSetUid]`. After the Pod
goes, DELETE carries both UID and resourceVersion preconditions. Each kubectl call
has a ten-second bound and a 2 MB output limit; reconciliation has a 30-second loop
bound. An in-progress call may finish after that loop deadline. Errors use fixed text.

Redelivery reads objects again. Only the recorded Pod controller or this stop's marker
proves ownership. Other objects with this run's name or labels block absence and stay
untouched. The handler rereads the current run before conditionally saving absence.
Its event id is SHA-256 of the JSON pair `[silo, stopEventId]`; conflicts reread up to
three times. Missing objects permit absence only for the saved stopping run and Pod.

`test/tools/cluster/mcp-personal-k3d.test.ts` uses real Kubernetes, NATS, PostgreSQL and OpenFGA.
Set `MCP_PERSONAL_K3D=1`, `DEV_STACK_ID` to a claimed secondary slot and `PG_TEST_URL`
to a disposable test database. Run with `--maxWorkers=1`. The test checks slot ownership,
uses a throwaway namespace and an on-node image with imagePullPolicy Never.

## Gateway publication preparation

The dispatcher registers `prepareGatewayConfigurationHandler` from
`@opencrane/tools-gateway-configuration/prepare`. It loads account cleanup
from `@opencrane/tools-accounts-maintenance/cleanup` and starts the scheduled scan
from `@opencrane/tools-accounts-maintenance/scan`.
Its `prepare-gateway-configuration` job handles `mcp.server_published`, verifies the saved
trigger and calls `prepareGatewayConfiguration` under the PostgreSQL advisory lock
`gateway-configuration:<silo>`. The dispatcher requires `CONTENT_DATABASE_URL`,
pointing to the same content database as models delivery. It uses the existing server
read role; projection-write credentials are not needed. The handler receives this
pool's root `Db`, so each lock uses its own connection. There is no jobs URL fallback.
Startup checks the URL and connects before creating handlers. Errors omit credentials.
A lost idle content connection stops the worker; a failed lock cannot prepare a generation.
Shutdown and startup failure close both pools after draining work.

The handler passes the job attempt's cancellation signal and deadline into preparation.
Waiting for a content connection and acquiring the lock together have a one-second limit.
Attempt expiry cancels that wait or stops preparation's history reads. A late read cannot
reach an append. The conditional append receives the same signal and deadline; the lock
is released only after preparation stops. `test/gateway/gateway-configuration.test.ts` checks
expiry while waiting and while holding the lock, with no saved generation after either.

`DATABASE_URL` still owns HandlerRuntime, its manifest, checkpoint, queue and receipts.
Nightly projection reads, memory cleanup verification and configured connection cleanup
also use the content pool. Memory cleanup requires this separate connection; it never
uses the jobs transaction to read projection checkpoints or saved facts.
No projection tables are created in jobs. Connection cleanup and scans take the same
content profile lock as staging, through separate clients. Custody stays optional;
this binding does not configure or enable it.
`test/workers/dispatch/worker-gateway.test.ts` starts the real dispatcher with two disposable databases
and a content read role. It pauses real delivery and preparation in both orders, checks
configuration refusal and connection loss, and checks that jobs stay separate.
`test/memory/worker-memory-cleanup.test.ts` retains correction and forget jobs across dispatcher
restart with real NATS and separate databases. It checks one completion per change,
key deletion, unchanged job ids and no second completion after another restart.
Stage B owns fresh-install live proof; these fixture checks do not establish it.
Legacy or stale intent completes
without an append. Store failures retry. Enable it through the normal offline
handler subscription upgrade before restarting the dispatcher. Replay never runs it.

## Correction cleanup (Part of #95, row 4 first part)

Correction cleanup deletes superseded keys and all revisions of dependent facts.
It retains the current replacement and its reusable next-revision candidate.
Completion requires caught-up rows beyond the superseded revision and no hidden search
text. Recovery and exhaustion use the original correction id, like forget.
The nightly selector reads the corrected revision. Personal HTTP corrections now use this
same cleanup worker. The server preserves sources/dependencies and reserves revision keys.
Group, notes and MCP correction remain unavailable.
Fresh-install HTTP correction qualification: NOT RUN.

## Personal connection cleanup

The dispatcher enables `cleanup-connection` only when `CONNECTION_CUSTODY_FILE` names
its private mounted JSON configuration. [Worker setup](src/worker/connection-maintenance.ts)
calls `connectionCustodyFromFile` from `@opencrane/secrets` once. The queue receives
only `recover`, `remove` and `retire` bound to that store. Neither job receives the
keyring, journal or a method to read active credentials.
Invalid configuration stops startup with fixed text.
The file contains `apiUrl` (loopback HTTP proxy), `namespace`, `journalDirectory`,
`currentKeyId` and `keys` (a map of ids to base64 HMAC values, each 32–128 bytes).
The file belongs in private secret-store mounts, never in events, logs or source control.
The worker shares the namespace, keyring and journal directory with the staging host.
Older key ids stay configured while their generations exist. The worker also shares
the content database with staging, so their profile locks coordinate with each other.
The wired lock tests use synthetic custody; the existing custody suite retains the
exact UID/resourceVersion deletion checks. Connection-loss tests drain active work
before either database pool closes.

The handler uses the normal five retries with exponential backoff, starting at one second.
After exhaustion it keeps material and the failed job. Operators can retry the original job;
the scheduled scan can also find retained objects without changing the failed job.
Replay does not register this handler. Live Kubernetes/provider checks: NOT RUN.

## Hosted MCP admission

`mcp-hosted-template.json` defines the shared, credential-free StatefulSet. Its image
placeholder admits nothing. The operator's `mcp-approved-images` ConfigMap maps the
64-character spec digest to the approved image digest. Workload and Pod annotations
use `opencrane.ai/mcp-spec`. Only `mcp-lifecycle` may create or change workload specs;
updates only change replicas between zero and one. Controller maintenance stays allowed.
`MCP_HOSTED_K3D=1 DEV_STACK_ID=1 nice -n 10 npm test -- apps/ops/test/tools/cluster/mcp-hosted-k3d.test.ts`
checks admission, including hosted and computer Pod resize requests, in disposable
namespaces on a claimed, stopped secondary slot. The device, privileged and missing-limit tests copy the relevant generated
validation into an isolated policy. These fixtures are valid for Kubernetes; other
template rules cannot hide a missing check.
The fixture installs `infra/dev-stack/mcp-resources.mjs`. It checks four admitted Pods
and fifth-Pod quota refusal, each total resource limit, and real gateway/upstream
TCP connections. Separate listener Pods use Python from the existing reviewed
computer image, with the hosted template's security and resource settings. Those
ordinary fixtures have their own namespaces and no admission policy, because the
computer entrypoint cannot run as an admitted hosted tool. The admission tests
still use the exact template in a separate namespace. No new image is built.
Each denied route must connect after its directional policy is removed and fail
again after restoration. Metadata is skipped if it has no reachable listener with
the policy removed; that timeout cannot prove isolation. Cleanup checks namespace
UIDs and policy/binding UIDs before any deletion. Random ownership labels also
cover partially completed creates. Hosted resize waits for Pod deletion and quota
usage to settle. The independent count check raises only the CPU and memory totals,
then restores them. Upstream rules require same-silo Pods approved by UID label;
raw IPs are refused. The live connection checks include node API and kubelet ports,
unlabelled Pods, withdrawn bindings and lifecycle GET/POST proxy refusal. Listener
health requests use the gateway path. The shared journey guard refuses owner runs.
Hosted admission checks separately refuse every fleet marker before setup, including
an empty marker; secondary stand-in core journeys may still run in fleet tasks. No runtime start path or
hosted dispatch is connected. See the [receipt](../../docs/process/p3-6-pr8b/receipt.md).

## Scheduled private connection maintenance

After subscription checks, `startWorkers` starts `scanConnections` without awaiting it.
The loop receives the configured `SILO_ID`, the three bound cleanup operations
and `candidates` to list private copies. [The dispatcher test](test/workers/connection-authority.test.ts)
checks the actual methods passed to both jobs. Unset or missing configuration leaves
both disabled. Malformed configuration stops startup.
The worker aborts and waits for the runtime, watcher and scan to settle before closing
its event store and database. A failed task cannot skip that wait. A rejected scan logs
fixed text without the error object, sets a failed exit code and aborts the worker.
The loop's [contract](../../libs/tools/accounts/README.robot.md#scheduled-connection-scans)
owns timing, continuation retries and safe logging. Worker tests cover configured and
missing files, changed subscriptions, and dispatch while the first list request hangs.
Shutdown tests hold that response until after SIGTERM and the runtime has stopped,
including when the watcher rejects. A test-only module loader injects watcher and scan
failures. The scan failure test checks automatic shutdown and private error redaction.
Watcher, recovery marker and worker failures pass through
[`serviceLogCause`](../../libs/observability/sanitisation/README.robot.md) before
logging. The watcher test checks that the message survives and that the log omits
the private authorisation value. Shutdown still waits for the original watcher.

## Other worker responsibilities

The owner confirmation reaction checks that the successor is still an active
member before confirming an appointment. The provider default reaction preserves
later choices and pauses when delivery repeats.

Only human requests count as waiting computer work. Routine posts do not keep a
computer busy after its active turns end. The lifecycle worker claims one computer
per assistant, including shared group assistants.

The [departure rules](#departure-cleanup), [connection cleanup rules](#personal-connection-cleanup)
and [memory cleanup rules](#verified-memory-key-cleanup) hold the retry and recovery
details moved out of the package overview. Memory cleanup keeps failed original
jobs and retries them in order on dispatcher restart. Operators can also retry them.
Hidden facts stay hidden while physical key removal is pending.

Hosted tools still cannot start through the application. The
[admission rules](#hosted-mcp-admission) describe the separate Kubernetes checks.

## Routine worker and offline replay

`npm run worker -w apps/ops -- routines` runs the routine read-table projection only.
It uses the usual projection NATS credentials and `DATABASE_URL`. It never starts
scheduling, dispatch, jobs, computer wake, model/tool calls or credential delivery.

`npm run replay -- routines --dry-run` reads the saved event positions without writing.
Stop readers, scheduler, dispatcher and effect workers before running
`npm run replay -- routines --confirm-routines-stopped --verify`.
The stopped confirmation is required before connecting to services for a real replay.
Verification detects a changed row and leaves existing rows/checkpoints intact.
A failed rebuild rolls back all changes. Replay needs no instruction keys.
The [projection contract](../../libs/projections/routines/README.robot.md#routine-records-and-offline-replay)
describes the saved rows and tests. Fresh-install live qualification is NOT RUN.

### Internal scheduled occurrence claim

`src/routines/occurrences/routine-due.ts` provides `claimRoutineDue(store, worker, input)` for the
command-only part of P4-24 row 8. It has no route, worker registration or caller
outside tests. Input names a routine, its expected event position, three saved
revisions and the next local date. Replacement fields refuse.

The command reads the routine's complete history with a ten-second deadline.
It uses the shared `foldRoutineHistory` check and the existing calendar calculation
to check the active definition and saved next slot. Slots may be at most sixty seconds late. Missing
times, overlap, legacy records, foreign history and changed revisions refuse.
One conditional append saves `routine.due` with the frozen definition and payer.
The calendar supplies the occurrence id; fixed prefixes derive the session, input,
turn, root and event ids. `startBy` stays sixty seconds after the first `firedAt`.
Retries compare the original full record, even after later runs finish or the
broker forgets duplicate ids. A changed request cannot reclaim a consumed slot.

The trusted worker supplies its silo, permission-service binding,
`checkCurrent(deadline)` ownership check and required lease `signal`.
The binding must name the same silo.
The command loads current owner membership and routine access through
`loadRoutineAccess`, including exact applied receipts. Both routine reads finish
before the two-second write window. `ownershipWriteAccess` watches only the member
and silo ownership streams; the conditional append checks the routine position.
No conversation history or execution service is called.

The worker check must confirm current ownership and honour its deadline. It runs
before append, immediately before publication, and before returning the saved
receipt. Retries check current owner access and worker ownership too. Access
refusals and broken history return the same fixed refusal without run or session
identifiers. Late repeated completions must match the original run binding; they
keep its first outcome and do not block old receipts or later claims. Recovery
returns saved facts, not permission to act. Both fold and receipt keep
`executionAvailable: false`.
The existing schema requires the server system identity on this internal event.

Cancellation is checked after awaited preparation, access and receipt reads.
The append receives the same lease signal, so its final check immediately before
publication refuses cancellation received during or after its access callback.
Pending reads keep their existing deadlines; cancellation does not detach them.

`test/routine-due.test.ts` uses disposable NATS and OpenFGA for claims, access
removal, missing membership, permission loss, races and recovery.
Ticks, catch-up, manual runs, activation,
deployment and fresh-install execution qualification remain later work.

### Routine leadership session

`src/routines/dispatch/routine-leadership.ts` provides `withRoutineLeadership(options, work)` for
P4-24 PR 8b, the first worker part of row 8. Options name the database URL, silo
and shutdown signal, with an optional structured logger. It creates its own
`connectProjectionDb` connection pool.
`Db.lock` holds `routine-leader:<silo>` on one checked-out PostgreSQL session.
It never takes `budget-leader:<silo>`. Acquisition waits at most one second.
Contention or failure returns the fixed error `Routine leadership unavailable`.
Before returning that error, it logs the acquisition, callback or release phase.
Session failures and failed probes are logged. Read timeouts do not cancel ownership.
Records keep only recognised adapter messages and error codes; arbitrary text, SQL, addresses,
stacks and adapter fields are excluded. Unrecognised errors use `Unclassified error`.

The callback receives `signal` and `checkCurrent(deadline)`. Pass both to
`claimRoutineDue` with the trusted silo and IAM binding. Each check queries the
held session, with the earlier of the original deadline and a one-second limit.
It checks cancellation and expiry again after the query. A background probe runs
between 100 ms waits, including while preparation waits outside an access check.
Read timeouts refuse that check without ending ownership: PostgreSQL still holds the
session lock. A later check must complete a fresh query before returning true. Other
query failures cancel the callback's signal. Shutdown cancels it immediately;
pending database checks finish within their existing deadline, at most one second.

The callback must honour cancellation and await every operation it starts before
returning. The helper waits for that callback, the probe and pending checks before
unlocking and closing the pool. It never detaches unfinished work to meet a timeout.
Each invocation has its own cancellation state. Old callbacks cannot use a later
session, including after a normal return or a thrown callback. Errors contain no
database address or callback error details. No routine history enters this check.

`test/routine-leadership.test.ts` uses real PostgreSQL, NATS and OpenFGA. It covers
competing sessions, other silos and budgets, terminated sessions during preparation,
replacement sessions, shutdown, callback failure, deadline expiry and draining a
pending check. A controlled-clock test sends a real query beyond one second while
fixture time stays frozen, checking that both the real lock and probe remain in use.
The real-latency tests keep native timers. Logging tests block the held session beyond the probe deadline and
check that callback canaries do not reach logs. Takeover tests pause the member-stream
read inside append's access
check and pause after that check returns. Both terminate the old session, verify a
replacement, then resume and confirm that the event count has not changed.
Real due commands cover withheld appends and receipts, lost replies,
owner refusal and unchanged `startBy`. Wake, model, tool and broker spies stay unused.
No worker registration, tick queue or command dispatch is added. Company execution
remains blocked; saved unverified company bearers grant no broker access.

### Internal checked occurrence skip

`src/routines/occurrences/routine-skip.ts` provides `skipRoutineOccurrence(store, worker, input)` for
P4-24 PR 8c, part of row 8. It takes the same expected position, revisions, local date
and trusted worker checks as due. One conditional append saves the existing
`routine.occurrence_skipped`; execution remains unavailable and there is no caller
outside tests. History precedes the short access check. Cancellation reaches the
store's final publication guard. Current owner access and leadership gate receipts too.

For a missing local time, `next` is null because the slot schema requires a real
instant. The command derives the first candidate after `effectiveAt` and the saved
cursor. It records the skip at the calendar's `checkAt`, retains the last real cursor
and saves the following slot by advancing from the skipped local date. A valid slot
at the same UTC instant as the gap boundary remains next. It never invents an instant
for the missing time.
For overlap, it checks the saved next slot, advances the cursor, and preserves the
occupied run, activation and Stop state. Both kinds refuse early or over-sixty-second
late writes and a clock moving backwards during append. Repeated hours use the first
offset. Lost replies and retries recover by the original expected position and full
saved event, beyond broker deduplication retention. Changed inputs refuse.

`test/routines/occurrences/routine-skip.test.ts` uses disposable NATS, PostgreSQL and OpenFGA with controlled
time. Daily gap tests cover Apia's missing 30 December 2011 and Brussels's missing
02:30 on 28 March 2027. They check the saved next slot, replay and retry without work.
It also covers occupied runs, races, recovery, access loss and cancellation
inside and after append's access check. Ticks, command dispatch and
fresh-install live qualification remain later work. Company credentials are unchanged.

### Checked routine downtime ranges

`src/routines/occurrences/routine-missed.ts` provides `recordRoutineMissed(store, worker, input)` for
P4-24 PRs 8d and 8g. Input has the same fields as due and skip. Endpoints, count, cursor,
next and the event id come from exact history and saved revisions, never replacement
input. One conditional append saves the existing `routine.occurrences_missed`, or
`routine.occurrence_skipped` when the checked range contains only a missing local time.
Daily and weekly schedules use the shared local calendar rules. Weekly progress
follows scheduled local dates and the saved ISO weekday, never seven UTC days.
Missing times and already claimed occurrences do not count; repeated hours count once. Only slots
older than sixty seconds count. At most 100 past candidates are inspected per call,
with the following candidate retained for another invocation. No empty range is saved.
Gap-only progress records a DST skip at the recovery time, keeps the last real cursor
and saves the next valid slot without adding to the missed count. The saved event id
and receipt use the same history and expected-position checks as missed ranges.
History finishes before the two-second member/ownership access check. The routine
position is checked on append. Cancellation reaches the final publication check;
current owner access and leadership are checked before returning any receipt.
Retries reconstruct the complete original event at its saved time and position,
even after broker deduplication expires. A range cannot advance over a previously
recorded range from the same schedule revision. Active runs, activation and Stop
stay unchanged. Receipts and replay keep execution unavailable.

`test/routines/occurrences/routine-missed.test.ts` covers calendar transitions, bounded progress, occupied
runs, races, lost replies, restart, access loss and cancellation during append.
The Brussels gap-only regression checks recovery on the next valid slot and exactly
sixty seconds later, one saved skip across concurrent calls and retries, replay, and
successful claiming of the next valid slot.
It uses disposable services and controlled time. Internal dispatch calls the writer;
no scheduler process is registered. Fresh-install live qualification remains NOT RUN.

`test/routines/occurrences/routine-missed-weekly.test.ts` checks Brussels spring and autumn, Lord Howe,
Apia and UTC. It covers the sixty-second limit, gap-only recovery, 201 valid old slots
in `[100, 100, 1]` steps, saved next/cursor checks, the effective-time boundary and
schedule edits. Real NATS and OpenFGA fixtures check racing writers, lost replies,
deduplication expiry, restart, changed requests, access loss and cancellation.
The weekly dispatch tests check one saved range, an occupied run and Stop, equal
PostgreSQL records after replay, and no execution calls. Access checks are unchanged.

### Bounded routine candidate inspection

`scanRoutineCandidates(db, store, worker)` is the discovery and event revalidation
part of P4-24 PR 8e. It takes the signal and `checkCurrent` from
`withRoutineLeadership`, a trusted silo, an optional clock and continuation.
It awaits all reads before returning. Cancellation, lost leadership, missing history
or unavailable projection data returns a fixed error. It refuses a backwards clock
within a page or when continuing from an earlier page.
The whole page has a ten-second read deadline; each ownership check has at most
one second. After nine seconds it starts no further candidates, leaving time for
the final ownership check. It returns counts and continuation through the last
fully checked candidate. An incomplete or unsafe read still refuses the call;
so do lost ownership, a failed final check or a page with no completed progress.
No routine history is read inside an access check.

The query reads at most 50 references in original event order using the
`(silo, created_position)` index. Edits preserve each row's original position;
a newly added routine follows existing candidates even when its id sorts earlier.
Older rows with an unknown original position refuse scanning until offline replay
restores it from events. It includes occupied, null-next,
paused, retired and legacy rows. A checkpoint behind the captured event-store
position refuses, including when the index is empty. Each selected stream is read
and folded from creation, checked against its projected position and checked again
against its latest event position. Projection JSON never decides eligibility.

Results contain only counts, continuation and `executionAvailable: false`.
Calendar observations distinguish future, at-most-sixty-second eligible, gap,
late, occupied and inactive records. These counts grant no authority and do not
prove that owner access would permit a command. A null continuation means the end
of the candidates visible to that page query, not that no work exists. A full or
time-limited page requires another call, which may be empty. Following each returned
continuation inspects each routine once in the scan, including additions projected
before the final page query. Later additions and changes to already inspected
routines belong to the next scan from the beginning.

Pickup is bounded by candidate count: with N earlier, uninspected routines, an
addition is reached within N + 1 calls that each complete at least one candidate,
or ceil((N + 1) / 50) full pages. Additions after the final query have that bound
in the next scan. Each call takes at most ten seconds of reads; caller delays,
projection lag and refused reads cannot have a wall-clock guarantee. There is no
automatic next scan while scheduling is disabled.

A continuation binds the silo, last routine id, original event position, projection
generation and last observed clock value. Old continuations without the position
and continuations from before a rebuild are refused. The caller must retain each
returned continuation; reusing one repeats that page, and losing it starts a new
scan. No durable progress or exactly-once execution is claimed by these counts.

The read-only API remains unchanged. P4-24 PR 8f adds
`dispatchRoutineCandidates(db, store, worker)` with a trusted `binding` alongside
silo, clock, continuation and the leadership signal/check. It uses the same bounded
inspection. Exact event positions, revisions and calendar dates select due, skip
or daily and weekly missed commands; counts never authorise writes. Future/inactive
rows do not write.
A previously saved due is recovered through its original checked command input,
including the position before its append. Its occurrence and `startBy` stay fixed.
Recovery does not advance that claimed slot. Later scheduling still needs a saved
schedule change; this slice adds no new cursor writer.

Dispatch awaits each command before counting progress. No further command starts
after the nine-second admission budget. An admitted command keeps its own read and
access deadlines and is drained even beyond the page budget. A fresh final leadership
check takes at most one second. Failure, cancellation or an unsafe result refuses
the whole page; no continuation claims that work completed. Retry reads events again.
Each call inspects a routine once; further bounded downtime ranges need another scan.
Read-only calls retain their ten-second read deadline. No tick, process setting,
sender, wake or enable switch is registered. Fresh-install live qualification is NOT RUN.

`test/routines/dispatch/routine-scan.test.ts` uses disposable PostgreSQL/NATS with real leadership,
projection and history reads. It covers 51-row pagination, silo exclusion, updates
between pages, insertion before the previous id, retained-cursor restart, replay,
old-table refusal, lag, changed events after selection, unavailable history after
progress, slow-read continuation, cancellation, backwards clocks, Brussels/Apia
and the sixty-second limit.
Replay and the read-only scan append no events and call no execution service.
`test/routine-dispatch.test.ts` adds real OpenFGA and checked writes, racing scans,
restart/dedupe recovery, changed access, lease loss, shutdown and page-budget checks.
Both paths keep execution unavailable. The read-only scan has no IAM port.

### Internal routine delivery callback

`dispatchRoutineCandidates` accepts an optional fourth callback for confirmed due receipts.
It passes the original leadership signal/check and awaits fully drained delivery.
Unknown delivery refuses progress; a long wake cannot admit another candidate after nine seconds.
The existing composition switch stays default-off. No production callback is registered.
See [the contract and tests](../../docs/process/p4-24-pr10g/README.robot.md).

The server composition now supplies bounded start completion through its production
bridge path. Dispatch still awaits the callback and rechecks leadership before progress.
Tests no longer supply a separate execution wait. The fourteen-second wake and
nine-second next-candidate cutoff retain their separate purposes.
See [the completion contract](../../docs/process/p4-24-pr10h/README.robot.md).

`runRoutineScheduler` is the checked scan entry for a future production callback.
With `enabled` absent or false, or `replay` true, it returns disabled without
reading or saving any routine. With `enabled: true`, it refuses before a due claim
if the callback and its checked dependencies are missing. The routines projection
worker calls this entry at startup with the single `ROUTINE_EXECUTION_ENABLED`
setting, which defaults off. With literal `true`, it validates `SILO_ID` and still
refuses enabled startup because
the budget actor, computer wake and company dispatch are absent. The same enabled option can be passed to the
server composition when the budget actor and bridge share a checked production
hand-off. `createRoutineDelivery` now carries the scheduler's checked due receipt,
leadership cancellation and original turn id into that composition. The test runs
this callback through `runRoutineScheduler`; the worker still supplies none of its
runtime dependencies. Public routine reads still report `executionAvailable: false`. See
[the build record](../../docs/process/p4-24-pr10i/README.robot.md).
`test/routine-dispatch.test.ts` checks that an enabled worker refuses a missing silo
and still makes no claim, hold or send when the silo is present.
`test/routine-dispatch.test.ts` starts the real worker with absent, false, true
and invalid settings. It checks continued projection work when off and startup
refusal without claims when on or invalid. It also checks the helper's exact
missing-delivery error without the leadership wrapper.

## Routine Stop ownership

The server's models process now reconciles saved routine prohibition with its existing
budget actor and checked finish command. This package still owns only routine read-table
replay and the disabled delivery helpers. Replay never calls Stop or finish.
See the [server contract](../server/README.robot.md#saved-routine-stop-recovery).

## Add-on request worker

The `mcp-catalogue` worker also runs the
[add-on request list](../../libs/projections/tools/addons/README.robot.md) and
`personalToolPermissions`. The list records requests and decisions. Server can only
read it. Replaying a request never adds a tool or grants access. Personal choices
are keyed by silo, member, server and tool. That table keeps the latest mode,
event position and saved time.
