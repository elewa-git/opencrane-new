# Capturing test output

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [In-memory logs for tests](../README.md) › Capturing test output

**Testing that logs protect private details**

Receive text from the logger → **Keep every write unchanged** → Read each line as a record

If the capture tool hid details itself, a test could miss a credential leaked by the service
logger. This code stores each write exactly as it arrives, then reads the combined text line
by line. It never hides or adds a field, so an exposed detail remains visible to the test.

## What it is responsible for

Preserve each write without dropping, masking or adding fields. A test can
then detect a leak in the service logger itself.

## Main files

- [memory-sink.ts](memory-sink.ts) collects writes and splits the combined text into lines.
- [record.ts](record.ts) reads a line and checks that it holds a JSON object.

## How it connects

The test logger writes here, and tests read either the original text or the checked records.

The [test logger](../../../../libs/observability/main/test/recording-logger.ts)
provides the output. Zod checks each root object against the
[log field types](../../../../libs/observability/redaction/src/sanitize.types.ts).

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/logging-fixture`
from the repository root. See the [examples](../test/README.md).
