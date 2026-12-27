# Checking log records

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [In-memory logs for tests](../README.md) › Checking log records

**Testing that logs protect private details**

Write an awkward log line → **Read the captured records** → Confirm valid records survive

Log checks are only useful if the tool capturing the logs is reliable. These tests feed it
split writes, empty lines, unusual property names and damaged records. A failure could mean
that other tests are missing fields or accepting broken records, which would weaken their
checks for private details.

## What it is responsible for

Check split writes, empty lines, special property names and malformed records.

## Main files

[The destination tests](memory-sink.test.ts) supply example JSON strings
without using a logger to generate the expected output.

## How it connects

Developers run these tests on the in-memory destination, while separate service logger tests
check it with a real logger.

The tests write to [the in-memory destination](../src/memory-sink.ts).
The [service logger tests](../../../../libs/observability/main/test/README.md)
check its use with a real logger.

<details>
<summary>Technical details</summary>

Catch missing fields and accidental changes to what the destination accepts.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run tests/fixtures/logging/test` from the root.
