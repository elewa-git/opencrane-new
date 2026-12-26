# Dispatcher setup

The dispatcher gives each reaction a place to hold its database transaction.
It must still be able to record new jobs when all the reactions are busy.

## What it is responsible for

Open separate PostgreSQL pools for reactions and short queue queries.
Let an operator preview or apply changes to the list of event subscriptions
without running any reactions.

## Main files

- [Dispatcher database](dispatcher-database.ts) reserves connections for
  reactions and a dispatcher lock. It closes both pools on shutdown.
- [Image inputs](hosted-image-inputs.ts) bind [local scanner inputs](../../../../libs/tools/images/inputs/README.md)
  to a registered tool image. The [local checks](images/README.md) start the tools.
- The [jobs command](jobs.ts) lists failed originals or cancels one at the operator's request.
- [Upgrade options](upgrade-options.ts) lists the command and the flags the operator can use.
- [Subscription upgrade](upgrade-handlers.ts) checks the command arguments
  before opening a database or connecting to the event log.

## How it connects

The [live worker](../worker.ts) and the [operator command](../ops.ts) use
the same [handler selection](../../../../libs/handlers/main/src/dispatcher/README.md).
The [jobs package](../../../../libs/handlers/jobs/README.md) queries the queue and applies
cancellations. [Handlers](../../../../libs/handlers/main/README.md) owns job delivery and
the upgrade procedure. Ops opens the connections and controls their lifetime.

## How to run or test it

Follow the [upgrade guide](../../README.robot.md#handler-subscription-upgrade)
before changing subscriptions. With a disposable PostgreSQL database, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/workers/database/`.
