# Demo response checks

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Shared test fixtures](../../../README.md) › [Demo MCP test server](../../README.md) › [Demo tool tests](../README.md) › Demo response checks

**Testing how assistants use outside tools**

Receive a demo reply → **Check its expected fields** → Use the quote in a test

A test should confirm that a reply has the expected form before relying on the quote inside
it. These checks describe the expected replies separately from the server that sends them. A
failure could mean that an account name is missing, an extra credential field has appeared
or the quote amount has changed.

## What it is responsible for

Keep expected wire values independent of the listener. A missing account name,
extra credential field or changed quote amount must fail the test.

## Main files

- [replies.ts](replies.ts) checks the JSON-RPC envelope and each kind of result.

## How it connects

The protocol and account tests pass each reply through these checks before using its
contents.

The [protocol and account tests](../README.md) check the replies with Zod.
The product inventory parser checks the tool definitions inside a catalogue.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run tests/fixtures/demo-mcp/test
```
