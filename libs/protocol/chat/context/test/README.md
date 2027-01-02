# Chat Context Tests

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Chat Message Contracts](../../README.md) › [Chat Context Contract](../README.md) › Chat Context Tests

This folder checks the member role carried in a chat context.

## Main file

[context-roles.test.ts](context-roles.test.ts) covers roles in the context contract.

## Boundaries

The test exercises the data contract. Role assignment and the permissions attached to a role are decided elsewhere.

## Verification

Vitest runs this file.

```sh
nice -n 10 npx vitest run libs/protocol/chat/context
```

The checks under test are in [context.ts](../src/context.ts).
