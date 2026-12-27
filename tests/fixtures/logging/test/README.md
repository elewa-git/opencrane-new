# Checking log records

Catch missing fields and accidental changes to what the destination accepts.

## What it is responsible for

Check split writes, empty lines, special property names and malformed records.

## Main files

[The destination tests](memory-sink.test.ts) supply example JSON strings
without using a logger to generate the expected output.

## How it connects

The tests write to [the in-memory destination](../src/memory-sink.ts).
The [service logger tests](../../../../libs/observability/main/test/README.md)
check its use with a real logger.

## How to run or test it

Run `nice -n 10 npx vitest run tests/fixtures/logging/test` from the root.
