# Conversation projections

A member needs to find the conversations they can still read.
A request to start a side conversation can be interrupted after the member
has already confirmed it. The server needs a way to find that request again.

## What it is responsible for

Read current joins in activity order. Keep unfinished requests searchable while the conversation feed continues
to show messages.

## Main files

[Conversation list](list/README.md) finds possible matches and checks for
changes to the visible rows.

[Child requests](children/README.md) records which requests still need
attention and which attempts have failed.

## How it connects

[Ops](../../../apps/ops/src/projector/README.md) runs the index alongside the
[conversation feed](../main/src/conversations.ts). The
[recovery reader](../../conversations/main/src/turns/children/recover-child-requests.ts)
checks the original event and current permissions.

## How to run or test it

Run the [list tests](list/README.md#how-to-run-or-test-it)
and the [request and recovery checks](children/README.md#how-to-run-or-test-it).
