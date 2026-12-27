# JSON field examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Extra JSON fields](../README.md) › JSON field examples

**Reading messages from a newer version**

Build messages with extra fields → **Check what survives and what fails** → Show any lost or invalid values

A client can receive extra fields that its screen does not yet use. These examples check
that supported values survive without being copied and that unsuitable ones are refused. A
failure could mean lost details from a newer sender or an invalid value being accepted.

## What it is responsible for

Check that supported fields survive without copying and unsuitable values fail.

## Main files

[message-json.test.ts](message-json.test.ts) checks nested objects, numbers,
sparse arrays and cycles.

## How it connects

Maintainers run the validator without a socket connection. The examples use nested objects,
numbers, lists with gaps and objects that contain themselves. The result shows whether a
change has altered how these cases are handled.

Exercise [the validator](../src/message-json.ts) without a socket connection.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/json/test` from the root.
