# Spending limits and receipts

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Budgets](../README.md) › Spending limits and receipts

**Managing spending limits**

Propose a new limit → **Check and prepare it** → Return the saved receipt

## What this is

An administrator may change a spending limit and lose the reply before seeing whether it
worked. This package prepares the change and finds the original receipt when the same
command is tried again. It can also restore a missing default payer on an older silo.

## Where it fits

Within [Budgets](../README.md), the [budget writer](../actor/src/actor.ts) uses this package
to prepare a change. [Server](../../../apps/server/src/integrations/routes.ts)
can look up a saved receipt. [Ops](../../../apps/ops/src/migrations/migrate-budget-default.ts)
and the writer can set a missing default payer when upgrading an older silo.

```mermaid
flowchart LR
  writer["Budget writer"] -.-> limits["Spending limits"]
  server["Server"] -.-> limits
  ops["Ops"] -.-> limits
  limits -.-> access["People and authorisation"]
  limits -.-> store["Event Store"]
  limits -.-> replay["Budget replay"]
  limits -.-> replies["Receipt and stop status"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Was this exact change already saved?"} -->|Yes| yesPath["Recover its original receipt"]
  decision -->|No| noPath["Check the new change"]
```

- Retrying the same command returns its original receipt and leaves any later limit in
  force.
- A different change under an existing command ID is rejected.
- An active member who has lost administrator access can still confirm their own change, but
  only a current administrator with permission can see the details.
- Restoring a missing default payer keeps existing limits, and the budget writer must be
  stopped or its lease held first.

<details>
<summary>Technical details</summary>

Prepare spending limits, recover saved receipts and restore a missing default payer.

A limit can cover the whole silo, a paying group or one assistant. The writer
uses the original receipt when a caller retries the same command after a
lost reply. A later limit stays in force.

</details>

## What it is responsible for

- Compare a retry with the saved command and reject a different change under the same ID.
- Report whether a stop was requested when the limit changed.
- Check current access before showing a saved receipt.
- Preserve existing limits when restoring a missing default payer.

## Processes it handles

The writer checks the budget stream before it starts the access check for
a new change. It checks again for a matching command after other writes
finish. If the reply was lost, the receipt comes from the original event
and the stop recorded for it. The [stop status](../../protocol/models/budgets/src/choices.ts)
tells the reader whether the writer asked for work to stop.

An active member who has lost administrator access can still confirm their
own change. Only a current administrator with permission can see the details.

## How to run or test it

Run from the repository root. The writer tests use local NATS and start
PostgreSQL and OpenFGA in Docker.

```sh
nice -n 10 npm run typecheck -w @opencrane/budgets-ceilings
nice -n 10 npx vitest run --maxWorkers=1 tests/integration/models/authority/test/budget-scope.test.ts
```

Use the migration only with the writer stopped or its lease held. Supply the
installation's Event Store, silo name and chosen payer ID.

```ts
import { migrateBudgetDefault } from '@opencrane/budgets-ceilings/migration';

await migrateBudgetDefault(store, silo, defaultPayingGroupId);
```

## Where to read more

See the [source guide](src/README.md) and [receipt rules](README.robot.md).
[Replay](../replay/README.md) explains how the writer restores its totals.
