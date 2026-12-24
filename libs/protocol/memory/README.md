# Memory messages

A member may still read a saved fact after losing access to its source.
The website needs to distinguish those two permissions.

## What it is responsible for

Check the data shared between Server and the Memory panel. Server determines
what the member may read. Web stores decide when to use a checked reply.

## Main files

[Reads](reads/README.md) checks the list of collections, each page of facts
and the details of one fact. [Saving](save/README.md) checks a new fact
before the member submits it. [Changes](changes/README.md)
checks commands for correcting and forgetting facts.
[Receipts](receipts/README.md) checks the replies to those commands.

## How it connects

[Web](../../../apps/web/state/memory/README.md) uses the checks in memory.
They do not read the event store or change access rights.

## How to run or test it

Run the [save tests](save/README.md#how-to-run-or-test-it),
[change tests](changes/README.md#how-to-run-or-test-it),
[read tests](reads/README.md#how-to-run-or-test-it) and
[receipt tests](receipts/README.md#how-to-run-or-test-it) from the root.
