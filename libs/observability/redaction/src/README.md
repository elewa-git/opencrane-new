# Redaction rules

Identify private fields and remove sensitive parts of addresses.

## What it is responsible for

Distinguish secrets from usage counters and references. Keep recognisable
paths while removing query text, fragments and selected identifiers.

## Main files

[Field checks](names.ts) recognise names that can hold credentials.
[Address checks](redact.ts) return the filtered text and define the shared
redaction marker. [Log fields](sanitize.types.ts) describe the values
the caller can pass.

## How it connects

[Server](../../../../apps/server/src/runtime/logging.ts) filters each request
address. The [log sanitiser](../../sanitisation/src/sanitize.ts) supplies nested
fields and chooses what to write. The rules have no network or storage access.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/observability-redaction`
from the root. See the [examples](../test/README.md).
