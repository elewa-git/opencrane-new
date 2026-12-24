# Private turns

When a private turn uses a memory that is later withdrawn, stop the affected
reply on the computer that still holds it.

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
- [Turn and socket types](stop.types.ts) describe the history and connection
  needed for the last check.

## How it connects

[Chat](../../chat/README.md) owns the socket. [Memory changes](../../../../../libs/memory/changes/README.md)
checks for revised facts. [Recall](../../../../../libs/memory/recall/src/withdrawal/README.md)
checks the saved turn and records withdrawal. The [Memory routes](../README.md)
handle human requests and the signed requests for tools separately.

## How to run or test it

With [Server test services](../../../test/README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory-stop.test.ts apps/server/test/memory-bridge-loss.test.ts`.
