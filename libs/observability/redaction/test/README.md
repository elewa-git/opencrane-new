# Redaction examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Observability](../../README.md) › [Log redaction](../README.md) › Redaction examples

**Keeping private data out of logs**

Supply a private value → **Apply the redaction rules** → Compare what remains visible

These examples show what a reader would still see after a private value has been filtered.
They cover different field spellings, token counts, credential references and addresses with
sign-in details. A failure could mean that a secret stays visible, or that a useful value
such as a usage count is hidden by mistake.

## What it is responsible for

Cover different field spellings, usage counts, credential references and
web addresses that can contain sign-in details.

## Main files

[Name examples](names.test.ts) distinguish a token count from a token.
[Address examples](redact.test.ts) compare the output with independent
paths and messages. These include a member change path without a query and
the fixed Fastify suffix for a missing route.

## How it connects

The tests call the rules directly, and the logger tests go on to inspect complete log lines.

These tests call the [rules](../src/README.md) directly. The
[logger tests](../../main/test/README.md) also inspect complete log lines.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/observability/redaction/test`
from the root. No database or running service is needed.
