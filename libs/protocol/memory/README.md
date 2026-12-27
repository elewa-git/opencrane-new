# Memory messages

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Protocol](../README.md) › Memory messages

**Using saved memory**

Open the Memory panel → **Check each message** → Show or change a fact

A member can lose access to a conversation and still be allowed to read a fact saved from
it. The website has to tell those two permissions apart. These shared checks confirm that
Memory requests and replies contain the details needed to do that.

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

The Memory panel's stores use these checks on replies from Server, then decide when a
checked reply can be used.

[Web](../../../apps/web/state/memory/README.md) uses the checks in memory.
They do not read the event store or change access rights.

### Business logic

- Server decides what each member may read, and these checks cannot change access rights.
- Saving, correcting and forgetting each have their own checks for the request and its
  reply.

## How to run or test it

Run the [save tests](save/README.md#how-to-run-or-test-it),
[change tests](changes/README.md#how-to-run-or-test-it),
[read tests](reads/README.md#how-to-run-or-test-it) and
[receipt tests](receipts/README.md#how-to-run-or-test-it) from the root.
