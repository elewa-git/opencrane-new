# Welcome chat examples

Show what a returning member can resume or archive.

## What it is responsible for

Check that a pending answer is distinguishable from an archive receipt.
Keep earlier records readable when they omit the generation.

## Main files

[Welcome examples](welcome.test.ts) cover the question, command IDs, answers,
approval and the result of an archive choice.

## How it connects

The tests exercise [the public messages](../src/README.md) using fixed replies.
They need neither a running Server nor a worker to finish an answer.

## How to run or test it

From the root run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/welcome/test`.
