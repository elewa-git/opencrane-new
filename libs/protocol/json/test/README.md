# JSON field examples

A client can receive extra fields that its screen does not yet use.

## What it is responsible for

Check that supported fields survive without copying and unsuitable values fail.

## Main files

[message-json.test.ts](message-json.test.ts) checks nested objects, numbers,
sparse arrays and cycles.

## How it connects

Exercise [the validator](../src/message-json.ts) without a socket connection.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/json/test` from the root.
