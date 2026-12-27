# Testing service log sanitisation

Verify what is still readable after a log entry has passed the final check.

## What it is responsible for

Check private headers, URLs, database errors, special property names, depth
limits, sparse arrays and the fallback for malformed data.

## Main files

[Sanitisation tests](sanitize.test.ts) supply examples of field objects
and finished log lines independently of the logger.

## How it connects

The [log fixture](../../../../tests/fixtures/logging/README.md) reads
checked lines. The [service logger tests](../../main/test/README.md)
also pass real failures through Pino.

## How to run or test it

Run `nice -n 10 npx vitest run libs/observability/sanitisation/test`
from the repository root.
