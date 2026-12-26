# Lossless JSON tests

Check the format shared by tool requests and approval records.

## What it is responsible for

Keep number spellings distinct, preserve array order and refuse ambiguous names
or malformed strings.

## Main files

[Reader tests](lossless-json.test.ts) check the exact text and digest produced
by the [reader](../src/lossless-json.ts).

## How it connects

A fresh Node process imports the reader and the [digest package](../../digest/README.md).
These tests use local examples and require no external tool server.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/json/test`.
