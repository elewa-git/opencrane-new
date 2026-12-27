# Budget leadership

## Entry point

[The private launcher](../../infra/dev-stack/private-services.ts) passes
`runBudget` to [runPrivateServices](../server/src/models-main.ts). The
existing models process still owns both database pools and the event store.
The launcher starts the settlement listener. The separate spending and usage listeners
are available to tests. No deployment enables them yet.

## Lease and defaults

[runBudget](src/main.ts) calls the PostgreSQL [session lock](../../libs/projections/database/src/pg.ts)
with `budget-leader:<silo>`. Inside that callback it creates one
[BudgetActor](../../libs/models/main/src/budgets/actor.ts) on the supplied event store.
`DEFAULT_PAYING_GROUP_ID` falls back to `installation-default` when unset.
The writer's initial ceilings are 2,000 cents a day and 20,000 cents a month.
Recorded limits survive restart. Replay and the period append finish before
the caller receives the writer.

## Isolated writer process

[The standalone entry point](src/command-main.ts) exercises `POST /budgets`
without a local Gateway actor. Run it through the
[process test](test/commands.test.ts) on a disposable silo only. A normal
installation already holds the same lease. The private launcher and chart
do not start this process.

[Settings](src/command/settings.ts) require all of the following.

| Settings | Purpose |
| --- | --- |
| `BUDGET_COMMAND_PORT` | Dedicated loopback TCP port from 1 to 65535 |
| `BUDGET_COMMAND_CA_FILE`, `BUDGET_COMMAND_CERT_FILE`, `BUDGET_COMMAND_KEY_FILE` | Absolute paths to the dedicated issuer certificate, writer certificate and private TLS key |
| `MODEL_JWKS_FILE`, `TOKEN_ISSUER` | Absolute path to [public verification keys](../../libs/auth/workloads/README.robot.md) and their HTTPS issuer |
| `DATABASE_URL` | Loopback PostgreSQL URL with an explicit port, no query or fragment |
| `SILO_ID`, `OPENFGA_API_URL`, `OPENFGA_STORE_ID`, `OPENFGA_MODEL_ID` | [OpenFGA binding](../../libs/authz/settings/README.robot.md) on loopback |
| `NATS_URL`, `NATS_INBOX_PREFIX` | Local fixture address `127.0.0.1:<port>` and `_INBOX.budget` |
| `NATS_CA_FILE`, `NATS_CERT_FILE`, `NATS_KEY_FILE`, `NATS_NKEY_SEED_FILE` | Absolute paths ending in `ca.crt`, `budget.crt`, `budget.key` and `budget.seed` |

Reject `TOKEN_SIGNING_KEY_FILE`. The process neither creates a token issuer
nor generates TLS credentials. Reject the general NATS command files. The
[disposable Budget user](../../tests/fixtures/nats-network/test/fixture/README.md)
can append only to `ev.budget.<silo>`. Its NATS key, TLS client identity and
reply inbox belong to this writer alone. The [isolated NATS role](../../libs/event-store/main/README.robot.md#isolated-budget-writer)
also refuses ordinary command writes to the budget stream. Only the fixture's
separate administrator can create or restore the event log. Neither writer
receives those credentials. The installed process still owns settlement,
usage, dispatch checks and periodic changes.

Before requesting the lease, check that the event log and permission model
answer. A standby has 60 seconds to take the lease. `SIGTERM` or `SIGINT`
cancels its wait. Announce `Budget command listener ready` only after replay
and a live check of the locked connection. [Probe that session](src/command/lease.ts)
before each change and every 100 milliseconds between checks. If a check
fails, drain accepted changes, close the socket and exit with failure.

## Signed spending commands

The [installed Gateway](../../infra/dev-stack/private-gateway.ts) receives
a [spending operation](src/commands.ts) bound to the active writer. The
operation keeps the original locked database session inside Budget.
The Gateway command router must always receive a handler. It cannot choose
a different writer after a refusal or a lost reply.

For the private connection tests, call [startBudgetCommands](src/commands.ts)
inside the `runBudget` callback.
Pass [the active writer and its locked session](src/commands.types.ts), the
member permission store and the issuer’s public verification keys. Supply
a private port (zero for an unused local port) and only the
[writer role](../../libs/budgets/commands/README.robot.md#private-budget-connection).
Listen on loopback using mutual TLS. Only the dedicated Gateway client may
send `POST /budgets`. Return 404 for other paths and methods.

To exercise a DNS identity, pass the installation namespace as the fourth
argument to `startBudgetCommands`. Require the writer certificate for
`budget.<namespace>.svc`. The test listener still binds only on loopback.
The [test resolver](../../infra/dev-stack/test/service-name.ts) sends both
an expected name and a different namespace to that address. The wrong name
must leave the budget sequence unchanged. Neither DNS nor the spending
transport is enabled in the installed launcher.

The private listener checks the locked session before accepting a body.
Both routes use [changeBudget](../../libs/models/main/src/admission/gateway-commands.ts)
to check the signature. [Spending checks](../../libs/models/main/src/budgets/budget-config.ts)
verify the administrator and the selected scope. Probe the same session
within the original access deadline, then check access again. Repeat this
for a queued write or a saved receipt. Never take another pool connection.
A closed connection after an append leaves the result uncertain.
Confirm it with the same command ID. Never send a second change automatically.

Wait for `close()` before leaving the callback. Stop incomplete requests
and handshakes, then wait for accepted changes before releasing the lease.

## Private provider evidence

Only [isolated tests](test/usage/README.md) call
[startPrivateUsage](src/usage/listener.ts) from inside `runBudget`.
Use the leased database connection, its writer, a temporary loopback port
and the [usage identity](../../libs/budgets/commands/README.robot.md#usage-identities).
With a namespace the writer certificate must name `budget.<namespace>.svc`.
Check the lease at startup and again after reading each valid report.

Accept one `POST /usage` per authenticated connection. Reject another route
with 404. A malformed or extra field receives 400. Require a single JSON
value in strict UTF-8, subject to the private request limit of one mebibyte.
The [checked report](../../libs/events/effects/README.robot.md#gateway-reports)
supplies the permit and counts or a failure. A writer or lease error closes
the connection without confirming a write. HTTP 200 with only `id` confirms
the writer handled this permit. It makes no claim that a charge has settled.

Use the existing writer's event permissions for these tests. As with local
usage, the actor may need to save an effect, a security alert or a budget
change. The separate command-only process cannot do this. Do not attach
this listener to that process or give it wider event permissions.

## Poll order under the writer lease

After replay, `runBudget` binds [one poll](src/usage/poll.ts) to the writer and
its locked connection. Each `begin()` checks that session with `SELECT 1`
before returning a reader for one pass. The [models process](../server/src/models-main.ts)
checks its services before invoking the reader. Reject concurrent polls and
attempts to reuse the same reader.

Read NATS metadata and then ingest Gateway usage. Check the original session
again before `period()` and before `expire()`, with the command deadline for
each probe. Stop on the first failure. The actor still owns the UTC month
and three-minute expiry rule.

The [private usage fixture](test/usage/transport.test.ts) also accepts
reports over HTTP. It uses the command deadline for all three probes.
Supply `requireIdle` from the same private listener. Before a period or
expiry pass the listener must still be open and idle after the lease check.
An authenticated `POST /usage` counts as pending from acceptance of its
headers through the writer's response. A pending upload stops the poll
even if the reader has no lines to send. The next pass checks the lease
and reads usage again.

The reader advances past each confirmed line even if a later line fails.
An incomplete last line waits for the next regular read. The shutdown
read rejects a truncated line and never starts a new poll.

The installed process checks provider readiness before reading the file.
Its outage handler can retry a failure to reach the broker. A failure of
a poll's lease check always stops the process, even when the cause looks
like a broker timeout. Only in this case, close the private listeners
before stopping the Gateway child.

The listener sees only requests that reached Budget. Before deploying separate
Gateway replicas, require every active reader to confirm delivery of all
complete reports up to the requested point before changing month or expiring
holds. For backup, stop and flush each child first, then require its
[final read](../agent-gateway/README.robot.md#gateway-usage-file) to succeed.
An idle listener alone cannot prove that a reader has finished. A missing
confirmation or a change of writer must prevent success. Keep each file
with its reader and check recovery after a reader or writer is replaced.
It cannot tell whether another Gateway has unsent reports or needs to
retry a disconnected request. It would also need permission to record effects and
alerts without gaining authority to grant permits. The command-only writer
has neither permission. It continues to probe its lease without running this poll.

## Private settlement listener

The [launcher](../../infra/dev-stack/private-services.ts) supplies
`BUDGET_SETTLEMENT_PORT`. Development uses 43005 on the main stack and
25115 or 25215 on the secondary stacks. The packaged dispatcher uses
`BUDGET_SETTLEMENT_URL=http://server:43005` while the services share a Pod.
The [network policy](../../infra/package/chart/templates/services.yaml)
allows the dispatcher to reach this port. Keep this address off other workers.

Call [startSettlement](src/settlement.ts) with a running writer and its local port.
It binds to loopback. Port zero requests an unused port in tests. Wait for
`close()` before releasing the writer lease. Closing the listener interrupts
incomplete bodies. If a worker disconnects during a charge, wait for the
writer to finish. Repeated close calls wait for the same operation.
See the [accepted event references](../../libs/budgets/writer/README.robot.md#settlement-jobs).

Only [isolated tests](test/settlement/README.md) call `startPrivateSettlement`.
Supply the current writer, locked database connection, local port, writer
[settlement credentials](../../libs/budgets/commands/README.robot.md#settlement-identities)
and optional namespace. Verify the lease before opening the socket and after
reading a valid event reference. The same receiver validates the saved fields
and records refusals. Both listeners use the same shutdown operation.

Run these tests with the original writer's event permissions. A lost Computer
can cause an `effect-<permit>` record. An unmatched report can require a
`security-<permit>` alert. Refusals use `decision-<request>` for the audit.
The standalone spending process cannot save these events and does not
start this listener. The installed dispatcher still uses its local URL.

## Failure and shutdown

Reject if locking is unavailable or replay fails. Only a successful start
invokes `serve(locked, actor)`. Keep the connection locked until the returned
promise settles, including any listener cleanup. Let the database adapter
release the lease. Return failures to the process that handles termination
signals and closes the shared event store and pools.

## Verification

[The startup tests](test/main.test.ts) use temporary JetStream storage and
a controlled lease. They check the exact lease key, locked connection, initial
limits, default and configured payer, and cleanup after failure. They do not
establish independent Pod restart or failover.
