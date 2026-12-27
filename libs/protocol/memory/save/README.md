# Saving a Memory fact

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Memory messages](../README.md) › Saving a Memory fact

**Saving something to memory**

Write a fact or preference → **Check the draft and command** → Confirm the saved fact

## What this is

A member may start writing a fact before choosing where to keep it. Checking the text early
lets them correct a problem before they send it. The full request is checked later, once it
includes a command ID and the references behind the fact.

## Where it fits

The Web store checks the draft, then Server passes the full command to the Memory service,
which decides who may write and records the event.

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

### Business logic

- Draft text must meet the limits on its length in bytes and the characters it contains.
- Each entry must be identified as a fact or a preference, and its sources and earlier
  revisions are checked too.
- These checks cannot grant access or save anything themselves.
- If a reply is lost, Web can use the same command ID to check the result, and the service
  decides whether the change already took effect.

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
nice -n 10 npx vitest run libs/protocol/memory/save/test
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
