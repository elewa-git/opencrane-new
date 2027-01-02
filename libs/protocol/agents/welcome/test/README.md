# Welcome chat examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about assistants](../../README.md) › [Welcome chat messages](../README.md) › Welcome chat examples

**Completing the welcome chat**

Read a fixed reply → **Check its saved state** → Compare the expected result

A returning member needs to see whether their answer is waiting or their chat has been
archived. These examples check that Web can tell the two results apart.

## What it is responsible for

Check that a pending answer is distinguishable from an archive receipt.
Keep earlier records readable when they omit the generation.

## Main files

[Welcome examples](welcome.test.ts) cover the question, command IDs, answers,
approval and the result of an archive choice.

## How it connects

The tests exercise [the public messages](../src/README.md) using fixed replies.
They need neither a running Server nor a worker to finish an answer.

### Business logic

- Earlier records stay readable when they omit the generation.
- A failed example may mean that a reply is misread or an earlier record is refused.

## How to run or test it

From the root run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/welcome/test`.
