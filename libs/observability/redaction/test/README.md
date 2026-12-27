# Redaction examples

Check what remains visible when the logger handles a private value.

## What it is responsible for

Cover different field spellings, usage counts, credential references and
web addresses that can contain sign-in details.

## Main files

[Name examples](names.test.ts) distinguish a token count from a token.
[Address examples](redact.test.ts) compare the output with independent
paths and messages.

## How it connects

These tests call the [rules](../src/README.md) directly. The
[logger tests](../../main/test/README.md) also inspect complete log lines.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/observability/redaction/test`
from the root. No database or running service is needed.
