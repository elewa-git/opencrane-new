# Budget settlement

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Budgets](../README.md) › Budget settlement

**Settling model charges**

Load saved report → **Check call and price** → Give actor the result

## What this is

A provider can send the same receipt twice or correct it later. This package compares each
report with the original model call and its saved price, so the budget actor can count the
call once. Reports with different token counts stay distinct even when their costs round to
the same number of cents.

## Where it fits

Within [Budgets](../README.md), this package runs in memory for the
[budget actor](../../models/main/src/budgets/actor.ts). The actor loads
the reservation and reports from the silo event log. It alone can save
the charge. The [private launcher](../../../apps/server/src/models-main.ts)
also uses this package to pass reports to the actor during polling and shutdown.
Neither operation needs provider credentials.

```mermaid
flowchart LR
  reader["Gateway usage reader"] -->|Checked report| local["Local reporter"]
  local -->|Observation or uncertainty| actor["Budget actor"]
  actor -.-> check["Budget settlement"]
  check -.-> prices["Model pricing"]
  check -.-> replay["Budget replay"]
  check -.-> reports["Effect events"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Does a second valid report show the same usage?"} -->|Yes| yesPath["Add no further charge"]
  decision -->|No| noPath["Let the actor record a conflict"]
```

- A receipt must match the permit, computer, model and saved price of the original call.
- The live settlement listener accepts references to saved events, so callers cannot send it
  money amounts.
- When valid reports differ, the budget actor keeps the usage behind the highest verified
  charge and can record the conflict.
- A decision on a disputed call must come from an authorised person, name the right
  reservation and include evidence from the original call.

<details>
<summary>Technical details</summary>

Check a reported charge against the original model call and its saved price.
Pass provider reports to the active budget writer.

A provider can send the same receipt twice or correct it later. The
budget writer needs to count the call once and keep disagreements visible
for review. Two reports can round to the same number of cents even when
their token counts differ.

</details>

## What it is responsible for

- Keep a failed report ready for the next poll by passing writer errors back to the reader.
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
