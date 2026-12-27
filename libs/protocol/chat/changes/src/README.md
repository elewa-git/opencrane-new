# Chat change source

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Chat Message Contracts](../../README.md) › [Chat change replies](../README.md) › Chat change source

This folder holds the schemas that check replies to chat changes. Callers reach them through `@opencrane/protocol-chat-changes`.

## Main file

[`changes.ts`](changes.ts) is the package entry point. It defines three schemas.

- `chatChangeSchema` checks the full receipt for a saved change.
- `chatMessageRefusalSchema` checks a refused message and its reason.
- `savedChatMessageSchema` confirms the original message after a lost response.

The saved message schema reuses the `status` and `commandId` definitions from the full receipt, which keeps the two contracts aligned.

## Boundaries

The code here describes and checks data. Saving changes, deciding on access or refusals, updating projections and retrying requests all belong to other parts of the system.

The welcome refusal reason comes from `@opencrane/protocol-agents-welcome/types`. The append status and projection progress checks come from `@opencrane/protocol-record-receipts/progress`.

## Who calls it

The server, Web and `conversations-preferences` import these schemas at runtime.

## Verification

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/protocol/chat/changes
```

## Linked files

- [Package overview](../README.md)
- [Technical guide](../README.robot.md)
