# Saving a Memory fact

## What this is

Check a new fact or preference before a member saves it.
Web can check the text while the member is still choosing where to save it.
The service also needs a command ID and the references behind the fact.

## Where it fits

The [Web store](../../../../apps/web/state/memory/memory-panel-store-input.ts)
checks the draft. [Server](../../../../apps/server/src/memory/README.md) passes
the command to [Memory changes](../../../memory/changes/README.md), which checks
who may write in the selected collection and records the event. This
[Memory](../README.md) package checks fields in memory. It cannot grant access,
save a fact or contact a search service.

```mermaid
flowchart LR
  web["Web<br/>draft"] -->|submits the fact| server["Server<br/>access and command"]
  web -.-> save["Protocol<br/>save checks"]
  server -.-> changes["Memory<br/>writes and recovery"]
  changes -.-> save
  save -.-> events["Memory events<br/>text and reference rules"]
```

## What it is responsible for

- Check draft text by its length in bytes and the characters it contains.
- Check whether the member supplied a fact or a preference.
- Check the sources and earlier revisions supplied with a new fact.

## Processes it handles

A member may correct a draft before sending it. If the reply is lost,
Web can use the same command ID to check the result. The service decides
whether a change already took effect. The [receipt](../receipts/README.md)
tells Web which fact was saved.

## How to run or test it

Run at the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-memory-save
nice -n 10 npx vitest run libs/protocol/main/test/memory-target.test.ts
```

Check just the draft before the member chooses the remaining fields.

```ts
import { commandInput } from '@opencrane/protocol-memory-save';

const draft = commandInput.shape.text.safeParse('Use short meeting titles.');
```

## Where to read more

- [Input fields](README.robot.md) lists the exact text and reference limits.
- [Source](src/README.md) shows where the shared checks come from.
- [Protocol](../../README.md) connects the browser and service contracts.
