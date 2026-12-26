# Budget leadership

## Entry point

[The private launcher](../../infra/dev-stack/private-services.ts) passes
`runBudget` to [runPrivateServices](../server/src/models-main.ts). The
existing models process still owns both database pools and the event store.
The launcher starts the settlement listener. The separate spending command
listener is available to tests. No deployment enables it yet.

## Lease and defaults

[runBudget](src/main.ts) calls the PostgreSQL [session lock](../../libs/projections/main/src/pg.ts)
with `budget-leader:<silo>`. Inside that callback it creates one
[BudgetActor](../../libs/models/main/src/budgets/actor.ts) on the supplied event store.
`DEFAULT_PAYING_GROUP_ID` falls back to `installation-default` when unset.
The writer's initial ceilings are 2,000 cents a day and 20,000 cents a month.
Recorded limits survive restart. Replay and the period append finish before
the caller receives the writer.

## Signed spending commands

Call [startBudgetCommands](src/commands.ts) inside the `runBudget` callback.
Pass [the active writer and its locked session](src/commands.types.ts), the
member permission store and the issuer’s public verification keys. Supply
a private port (zero for an unused local port) and only the
[writer role](../../libs/budgets/commands/README.robot.md#private-budget-connection).
Listen on loopback using mutual TLS. Only the dedicated Gateway client may
send `POST /budgets`. Return 404 for other paths and methods.

Check the locked session before passing the signed request to
[changeBudget](../../libs/models/main/src/admission/gateway-commands.ts).
It checks the signature and member, then asks the same writer to apply the
change. A closed connection after an append leaves the result uncertain.
Confirm it with the same command ID. Never send a second change automatically.

Wait for `close()` before leaving the callback. Stop incomplete requests
and handshakes, then wait for accepted changes before releasing the lease.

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
