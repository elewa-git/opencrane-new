# Registry examples

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Event registry tests](../../README.md) › [Checks for all registered events](../README.md) › Registry examples

**Adding an event to the registry**

Register an example event → **Test the accepted fields** → Find any field that breaks a rule

Events written by different parts of OpenCrane can drift apart in how they store money, text
or private references. These examples hold them to common rules and inspect nested fields
that a valid example may leave out. A failure could mean that an event accepts a raw
credential, a fraction of a cent or unsafe text.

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

The tests call the registered validators in memory, and only test code adds malformed fields
to an example.

These tests call the [registered validators](../../../../libs/events/main/src/registry.ts)
in memory. Only test code adds malformed fields to an example.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/registry/test`.
The [suite guide](../README.md) gives the type check.
