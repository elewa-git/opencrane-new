# Computer message examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Computer messages](../README.md) › Computer message examples

**Receiving an assistant's reply**

Create an example message → **Check its type** → Try the stricter check

A Computer may send a type of message that Server does not yet understand. These examples
show why the first check must leave every field untouched. A failure could mean that a
message without a type is accepted, or that an unexpected field disappears before the
stricter check can reject it.

## What it is responsible for

Show why the first check must leave every field on the message.

## Main files

[computer-frame.test.ts](computer-frame.test.ts) checks missing types,
unchanged messages and rejection of unexpected fields.

## How it connects

The test calls the [public validator](../src/computer-frame.ts) and
uses a strict Zod schema to stand in for the receiving operation.
No live Computer or storage is needed.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/conversations/frames/test/`
from the repository root. See the [contract](../README.robot.md).
