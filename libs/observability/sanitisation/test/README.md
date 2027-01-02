# Testing service log sanitisation

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Observability](../../README.md) › [Safe service log output](../README.md) › Testing service log sanitisation

**Keeping private data out of logs**

Supply a difficult log entry → **Run the final check** → Inspect what is still readable

These tests check what remains readable after a log entry has passed its final check. They
cover private headers, addresses, database errors, unusual property names, deep nesting,
sparse arrays and malformed data. A failure could mean that private details reach the log,
or that a damaged line is written without its safe replacement.

## What it is responsible for

Check private headers, URLs, database errors, special property names, depth
limits, sparse arrays and the fallback for malformed data.

## Main files

[Sanitisation tests](sanitize.test.ts) supply examples of field objects
and finished log lines independently of the logger.

## How it connects

The examples run independently of the logger, whose own tests also send real failures
through the full logging path.

The [log fixture](../../../../tests/fixtures/logging/README.md) reads
checked lines. The [service logger tests](../../main/test/README.md)
also pass real failures through Pino.

## How to run or test it

Run `nice -n 10 npx vitest run libs/observability/sanitisation/test`
from the repository root.
