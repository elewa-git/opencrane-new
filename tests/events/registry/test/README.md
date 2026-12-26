# Registry examples

Use these tests to compare the choices of different event writers.

## What it is responsible for

Keep examples readable and reject malformed and private fields. Inspect accepted
schema fields at every depth, including fields absent from a valid example.

## Main files

- [Generated examples](generated-examples.test.ts) checks every registered example.
- [Money](money.test.ts) checks amount names and whole euro cents.
- [Privacy](security-rules.test.ts) checks credential references, digests and strict records.
- [Conversation text](conversation-plaintext.test.ts) checks text bounds and invalid characters.
- [Record fields](record.ts) inspects nested fields and adds examples to a copy of a schema.

## How it connects

These tests call the [registered validators](../../../../libs/events/main/src/registry.ts)
in memory. Only test code adds malformed fields to an example.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/registry/test`.
The [suite guide](../README.md) gives the type check.
