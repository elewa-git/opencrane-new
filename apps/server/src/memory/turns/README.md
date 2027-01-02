# Private turns

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Memory](../README.md) › Private turns

**Withdrawing a remembered fact**

Fact is withdrawn → **Stop the affected reply** → Computer confirms it cleared

Someone may forget or correct a fact while an assistant is still using it in a private
reply. This step finds the computer holding that reply and asks it to stop. Tracking
continues until the computer confirms that the reply has been cleared.

## What it is responsible for

Track each admitted private turn until the computer confirms it has cleared
the reply. Check the saved withdrawal and the live connection before sending
Stop. Never start a computer or reuse an old connection to interrupt a newer turn.

## Main files

- [The bridge](bridge.ts) tracks starts, checks for changes and accepts receipts
  for the original turn and thread.
- [Bridge types](bridge.types.ts) keep the start report, tracked reply and computer
  connection together while access is checked.
- [Stop delivery](stop.ts) checks the recorded withdrawal against the live
  computer generation before using the socket.
- [Turn and socket types](stop.types.ts) list the eight identity fields and the
  live socket details needed for the last check.

## How it connects

Chat owns the live connection, and the turn privacy check supplies the saved withdrawal that
permits the stop.

[Chat](../../chat/README.md) owns the socket. [Turn privacy](../../../../../libs/memory/turn-privacy/README.md)
checks revisions and records a withdrawal for the saved turn. The [Memory routes](../README.md)
handle human requests and the signed requests for tools separately.

### Business logic

```mermaid
flowchart TD
  decision{"Do the withdrawal and live connection match?"} -->|Yes| yesPath["Send Stop for that reply"]
  decision -->|No| noPath["Do not send Stop"]
```

- Both the withdrawal and the live connection are checked before Stop is sent.
- Stopping a reply never starts a computer or interrupts a newer turn through an old
  connection.

## How to run or test it

With [Server test services](../../../test/README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/context`.
