# Budget settlement

## What this is

Check a reported charge against the original model call and its saved price.

A provider can send the same receipt twice or correct it later. The
budget writer needs to count the call once and keep disagreements visible
for review. Two reports can round to the same number of cents even when
their token counts differ.

## Where it fits

Within [Budgets](../README.md), this package runs in memory for the
[budget actor](../../models/main/src/budgets/actor.ts). The actor loads
the reservation and reports from the silo event log. It alone can save
the charge. These checks need no database, network or provider credentials.

```mermaid
flowchart LR
  actor["Budget actor"] -.-> check["Budget settlement"]
  check -.-> prices["Model pricing"]
  check -.-> replay["Budget replay"]
  check -.-> reports["Effect events"]
```

## What it is responsible for

- Match the receipt to the permit, computer, model and saved price.
- Distinguish an exact repeat from a correction and a missing report.
- Compare costs before rounding and keep the usage behind the highest verified charge.
- Check who resolved a disputed call and which reservation they resolved.

## Processes it handles

The [Budget listener](../../../apps/budget/src/settlement.ts) receives
a reference to a saved event from the [worker](../writer/README.md).
The actor loads that event and checks the charge here. For example, a
second report of the same usage does not add another charge. If two
valid reports differ, the actor can record the conflict. An authorised
person can [resolve it](../../models/main/src/budgets/settlement/README.md)
with evidence from the original call.

## How to run or test it

Run from the repository root with the [test services](../../models/main/README.robot.md#run-and-test)
available.

```sh
nice -n 10 npm run typecheck -w @opencrane/budgets-settlement
nice -n 10 npx vitest run --maxWorkers=1 libs/models/main/test/reconcile.test.ts
```

Use the actor's saved reservation and the checked observation for that call.

```ts
import { matchesObservation } from '@opencrane/budgets-settlement';

const matches = matchesObservation(reservation, receipt);
```

## Where to read more

See the [source guide](src/README.md), [receipt rules](README.robot.md),
[model prices](../../models/pricing/README.md) and [replay rules](../replay/README.md).
