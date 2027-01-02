# Integration facts tests

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Integration facts for access settings](../README.md) › Integration facts tests

These tests protect the names and states that people see in an integration's access settings.

## Main file

[`integration-facts.test.ts`](integration-facts.test.ts) contains three Vitest cases.

- Recipient choices stay as member, team and assistant for both models and tools.
- Recorded grant operations stay distinct from the granted and revoked states shown to people.
- Saved grants report the known membership states, and permission progress is current or applying.

## Boundaries

The tests inspect schemas directly. They compare tool facts with the model access schemas from `@opencrane/protocol-models-access` where both must use the same names. Full server responses are checked in `apps/server/test/tools/integrations/integration-facts.test.ts`.

## Who uses it

Vitest runs these cases for maintainers changing the facts schema or the shared grant names.

## Check a change

Run the package type check alongside the Vitest cases.

```sh
nice -n 10 npm run typecheck -w libs/protocol/tools/facts
```

See the [source guide](../src/README.md) and the [technical guide](../README.robot.md).
