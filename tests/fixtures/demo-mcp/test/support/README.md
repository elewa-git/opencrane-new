# Demo response checks

Check what an MCP client receives in both demo modes.

## What it is responsible for

Keep expected wire values independent of the listener. A missing account name,
extra credential field or changed quote amount must fail the test.

## Main files

- [replies.ts](replies.ts) checks the JSON-RPC envelope and each kind of result.

## How it connects

The [protocol and account tests](../README.md) check the replies with Zod.
The product inventory parser checks the tool definitions inside a catalogue.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run tests/fixtures/demo-mcp/test
```
