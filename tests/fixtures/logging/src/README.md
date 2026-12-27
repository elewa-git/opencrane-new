# Capturing test output

Give tests a destination that keeps the exact text and can read it as records.

## What it is responsible for

Preserve each write without dropping, masking or adding fields. A test can
then detect a leak in the service logger itself.

## Main files

- [memory-sink.ts](memory-sink.ts) collects writes and splits the combined text into lines.
- [record.ts](record.ts) reads a line and checks that it holds a JSON object.

## How it connects

The [test logger](../../../../libs/observability/main/test/recording-logger.ts)
provides the output. Zod checks each root object against the
[log field types](../../../../libs/observability/redaction/src/sanitize.types.ts).

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/logging-fixture`
from the repository root. See the [examples](../test/README.md).
