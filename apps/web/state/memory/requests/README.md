# Memory requests

Read saved facts and check changes for the member using the current visit.

## What it is responsible for

Check every successful reply before returning it to the caller. Wait briefly
for a permission change when Server explicitly asks for that wait. Stop
waiting when access is refused or the active visit ends.

## Main files

[Reads](memory-panel-reads.ts) checks scopes, facts and sources against the
request. [Read outcomes](memory-panel-reads.types.ts) separate a hidden
fact from a failed read. [Changes](memory-change.ts) sends one command or
asks for its status. [Change outcomes](memory-change.types.ts) distinguish
an accepted receipt from a busy service or a lost reply.

## How it connects

[Panel stores](../README.md) own the selected scope and command id.
Use [Protocol](../../../../../libs/protocol/memory/README.md) to check replies
from [Server](../../../../server/src/memory/README.md). Sending a status
request never repeats a write.

## How to run or test it

Run the [panel tests](../README.md#how-to-run-or-test-it) for permission delays,
malformed replies and changes of scope.
