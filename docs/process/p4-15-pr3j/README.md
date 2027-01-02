# Private completed replies

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Private completed replies

**Receiving a private reply**

Assistant computer completes a reply → **Server records that the words are unavailable** → Server checks the reader and tries delivery once

Someone in a private chat may need an answer whose words should never be saved. This record
covers the step that passes one completed reply to a reader who is already connected and
authorised. Browser display and streamed replies were outside this work, and memory
admission remains disabled.

The chat bridge takes the finished reply from the assistant computer and attempts a single
private delivery.

## What this is

The server can deliver one completed private reply without saving its words. Only an already connected, authorised reader can receive it.

## Where it fits

The chat bridge receives the reply from the assistant computer.

```mermaid
flowchart LR
  server["Server"] --> chat["Chat"]
  computer["Assistant computer"] -->|completed reply| chat
  chat -->|private notification| reader["Authenticated reader"]
  chat -->|checks fixed positions and references| memory["Memory"]
```

## What it is responsible for

- Keep reply bytes in bounded server memory until a single delivery attempt.
- Check the saved requester, turn, thread and generations.
- Refuse replies after memory or access changes.

## Processes it handles

The bridge sends a completed reply. The server saves only an unavailable-output
record, checks the current reader and loaded facts, and attempts delivery once.
A lost connection or failed check discards the bytes. Reconnecting cannot recover them.
The server records the access and memory positions it checked. Before sending, its
shared access check refuses any change beyond those positions.
Unrelated messages can continue while a valid reply is checked.

Browser display, browser clearance and streamed replies are not built here.
Memory admission remains disabled.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/private-output.test.ts --maxWorkers=1`.

## Where to read more

- [Detailed contract](README.robot.md).
- [Chat responsibilities](../../../apps/server/src/chat/README.md).
