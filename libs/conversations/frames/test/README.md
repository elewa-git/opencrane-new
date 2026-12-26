# Computer message examples

A new message type can arrive before Server understands the operation.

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
