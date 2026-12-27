# Tool policy tests

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Saved tool policies and review choices](../README.md) › Tool policy tests

These tests protect the save replies and review suggestions that people rely on when choosing how a tool may be used.

## Main file

[`tool-policy-reply.test.ts`](tool-policy-reply.test.ts) contains three Vitest cases.

- A valid appended policy is accepted. An uncertain status, a missing policy or an invalid sequence is refused.
- Append receipts accept positive whole-number positions and refuse unsupported statuses or damaged positions.
- Block remains a saved mode, while suggestions accept only Ask or Allow.

## Boundaries

The expected values are written in the test file, so a changed export cannot silently change the expectation. The cases call the schemas directly. Server routes and stored policies are tested in their own packages.

## Who uses it

Vitest runs these cases for maintainers changing policy fields, tool modes or save receipts.

## Check a change

Run the package type check alongside the Vitest cases.

```sh
nice -n 10 npm run typecheck -w libs/protocol/tools/policy
```

See the [source guide](../src/README.md) and the [technical guide](../README.robot.md).
