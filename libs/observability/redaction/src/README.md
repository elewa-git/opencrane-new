# Redaction rules

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Observability](../../README.md) › [Log redaction](../README.md) › Redaction rules

**Keeping private data out of logs**

Receive a field or address → **Apply the privacy rules** → Return the filtered value

A log may contain both a harmless token count and a real access token. These rules tell the
two apart and remove sensitive parts of web addresses, leaving a path that an operator can
still recognise.

## What it is responsible for

Distinguish secrets from usage counters and references. Keep recognisable
paths while removing query text, fragments and selected identifiers.

## Main files

[Field checks](names.ts) recognise names that can hold credentials.
[Address checks](redact.ts) return the filtered text and define the shared
redaction marker. [Log fields](sanitize.types.ts) describe the values
the caller can pass.

## How it connects

Server uses the rules on each request address, while the log sanitiser passes in nested
fields and chooses what to write.

[Server](../../../../apps/server/src/runtime/logging.ts) filters each request
address. The [log sanitiser](../../sanitisation/src/sanitize.ts) supplies nested
fields and chooses what to write. The rules have no network or storage access.

### Business logic

- Query text, fragments and selected identifiers are removed from addresses.
- Usage counters and references are treated separately from secrets.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/observability-redaction`
from the root. See the [examples](../test/README.md).
