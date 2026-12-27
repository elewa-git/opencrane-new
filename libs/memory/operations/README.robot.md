# Measuring Memory without copying private data

## Operation logs

Import from `@opencrane/memory-operations/operations`. The initial load, tools and writes
share [operations.ts](src/operations.ts) so a refusal has the same meaning
on every path. The logger name stays `server-memory`. Resolve at most eight
causes and report only a known reason or `unexpected_error`. Never pass
the error, a credential or user input to the logger. A timed operation
returns its original value or throws its original error. The
[Server guide](../../../apps/server/src/memory/README.robot.md) lists
the measured stages.

Import the [operation, step and outcome names](src/measurements.types.ts) from
`@opencrane/memory-operations/measurements.types`. Preserve their wire values
when changing callers so earlier and current logs remain comparable.

## Timings

Import `measureMemoryStep` and `memoryHistoryStep` from
`@opencrane/memory-operations/timing`. [Timings](src/memory-timing.ts) report
`memory.preparation_step` to `models-memory`. A step contains only the
kind of read, outcome and duration in milliseconds. Keep the original stream
name and identifiers out of the message.

## Tests

Run `nice -n 10 npm run typecheck -w @opencrane/memory-operations`. The
[refusal tests](../../../apps/server/test/memory/requests/initial-memory-refusal.test.ts)
cover known and private errors, nested causes and successful results.
The [access history tests](../main/test/memory-history.test.ts) check
that measuring the reader preserves its limits and results.
