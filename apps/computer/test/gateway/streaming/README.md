# Streaming a model reply

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Gateway access](../README.md) › Streaming a model reply

**Checking model replies**

Check the conversation's grant → **Stream or interrupt a reply** → Inspect what the caller receives

A model sends its reply piece by piece, and the connection can break before it finishes.
These tests check both complete and interrupted replies. A failure could make a cut-off
answer look finished, or let a model request start with a grant for another conversation.

## What it is responsible for

A complete reply should finish cleanly. If the connection ends too soon the
caller must see the interruption. A grant must match the actual conversation
before a model request can start.

## Main files

[Bridge proxy tests](bridge-proxy.test.ts) send real HTTP requests through
the local proxy and vary the response, thread and grant.

## How it connects

The tests send real HTTP requests through the Computer gateway used by Codex, and check
access against real permissions in a temporary service.

The [Computer gateway](../../../src/gateway/README.md) receives calls from
Codex. The access check uses NATS and a temporary OpenFGA service to exercise
the decision against real permissions.

<details>
<summary>Technical details</summary>

Check how the Computer handles a reply while the model is still writing.

</details>

## How to run or test it

With Docker and the repository's NATS binary available, run
`nice -n 10 npx vitest run apps/computer/test/gateway/streaming/`.
