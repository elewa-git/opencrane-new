# Budget registry tests

## What this is

Check the budget registry against provider choices, reservations and final charges.
A turn and the reservation that pays for its model call must agree on how to
identify a provider.

## Where it fits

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
