# Chat directory tests

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Chat Message Contracts](../../README.md) › [Chat directory protocol](../README.md) › Chat directory tests

This folder contains the automated Vitest checks for `@opencrane/protocol-chat-directory`.

## Main files

- [conversation-list.test.ts](conversation-list.test.ts) tests the conversation directory contracts exported by [../src/directory.ts](../src/directory.ts).

## Callers

Developers and automated verification runs execute this suite through Vitest to guard changes to the directory schemas and helpers.

## Boundaries

- Exercises contract validation and transformation behaviour in [../src/directory.ts](../src/directory.ts).
- Database queries, server routing and access enforcement are tested in the packages that own them.

## Verification

```bash
nice -n 10 npx vitest run libs/protocol/chat/directory
nice -n 10 npm run typecheck -w libs/protocol/chat/directory
```

## Related guides

- [../README.md](../README.md)
- [../README.robot.md](../README.robot.md)
- [../src/README.md](../src/README.md)
