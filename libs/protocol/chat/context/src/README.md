# Chat Context Source

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Chat Message Contracts](../../README.md) › [Chat Context Contract](../README.md) › Chat Context Source

This folder holds the checks for the member, assistant and options that surround a chat.

## Main file

[context.ts](context.ts) contains the chat context, plan offer and memory status checks. The root import `@opencrane/protocol-chat-context` exposes the file directly. The plan offer check is used inside the file and has no export of its own.

[context.types.ts](context.types.ts) contains the `ChatContext` and `MemoryAdmission` types. The type-only import `@opencrane/protocol-chat-context/types` exposes it directly.

## Boundaries

Role, model and ChatGPT account rules come from the packages that own them. This file combines those rules into one context. The decisions behind the reported values are made elsewhere.

## Who calls it

The server, web app, conversations code and `protocol-connection-socket` import this package.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/protocol/chat/context
nice -n 10 npx vitest run libs/protocol/chat/context
```

See the [technical guide](../README.robot.md) for exact fields and limits.
