# Budget registry tests

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Event registry tests](../README.md) › Budget registry tests

**Paying for a model call**

Reserve money for the call → **Check the provider and spending records agree** → Read the final charge

## What this is

Before an assistant calls a paid model, OpenCrane sets money aside for that call. The turn
and its reservation must name the provider in the same way, or the cost could be linked to
the wrong choice. These tests compare the saved records from the reservation through to the
final charge.

## Where it fits

Developers use the results to confirm that the registry applies the same checks as the
budget writer.

These [shared tests](../README.md) compare the [registered records](../../../libs/events/main/src/registry.ts)
with the [spending checks](../../../libs/events/budgets/main/README.md) and
[model reservations](../../../libs/events/budgets/records/README.md). The libraries
stay independent of the registry that consumes their definitions.

```mermaid
flowchart LR
  tests["Budget registry tests"] -.-> reader["Registry lookup"]
  reader -.-> definitions["Budget records"]
  tests -.-> turns["Turn checks"]
  tests -.-> definitions
  tests -.-> charges["Settlement checks"]
  definitions -.-> charges
```

### Business logic

- A turn that names a provider must also identify the selected model and the saved choice.
  Incomplete or invalid selections are refused at the start and end of a turn.
- Earlier turns saved without a provider choice must remain readable.
- A call that was never sent cannot incur a charge.
- An unresolved outcome has its own receipt, which keeps an uncertain cost separate from a
  call that never took place.
- The examples run in memory, contact no model provider and spend no money.

## What it is responsible for

- Verify the registry uses the checks that the writer uses for a hold and a settlement.
- Preserve earlier turn records without a provider choice.
- Reject an incomplete or invalid selection at the start and end of a turn.

## Processes it handles

When a turn names a provider, its record must also identify the selected model
and the saved choice. A dispatch that never took place cannot incur a charge.
A different receipt records when the outcome remains unresolved.

These examples run in memory. They contact no model provider and spend no money.

## How to run or test it

Run the checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/test-events-budgets
nice -n 10 npx vitest run --maxWorkers=1 tests/events/budgets/test
```

## Where to read more

- [Test contracts](README.robot.md) explains the accepted legacy cases.
- [Examples](test/README.md) links the test files.
- [Provider choices](../../../libs/events/models/providers/README.md) explains the saved selection.
