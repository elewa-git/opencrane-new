# Tool request examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Tool requests](../README.md) › Tool request examples

**Approving an assistant's tool call**

Supply an original request → **Check its numbers, names and conversation** → Confirm it is accepted or refused

An approval is useful only when it refers to exactly what the assistant asked to do. These
examples keep the precise text of each number. They also reject duplicate names and requests
that point to conflicting conversations.

## What it is responsible for

Keep precise number text for approval and reject duplicate names and conflicting threads.

## Main files

[Call tests](call.test.ts) supply original JSON strings and independent thread identifiers.

## How it connects

The tests run the request reader without starting a gateway, and a failure could mean that
an approval is matched to different arguments or to the wrong conversation.

The examples call the [request reader](../src/call.ts) without starting a gateway.

<details>
<summary>Technical details</summary>

Pin the message accepted before checking permission.

</details>

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it).
