# Conversation projections

A request to start a side conversation can be interrupted after the member
has already confirmed it. The server needs a way to find that request again.

## What it is responsible for

Keep unfinished requests searchable while the conversation feed continues
to show messages.

## Main files

[Child requests](children/README.md) records which requests still need
attention and which attempts have failed.

## How it connects

[Ops](../../../apps/ops/src/projector/README.md) runs the index alongside the
[conversation feed](../main/src/conversations.ts). The
[recovery reader](../../conversations/main/src/turns/children/recover-child-requests.ts)
checks the original event and current permissions.

## How to run or test it

Use the [request and recovery checks](children/README.md#how-to-run-or-test-it).
