# Codex request examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Models](../../README.md) › [Model and tool access tests](../README.md) › Codex request examples

**Checking an assistant's tool use**

Capture a Codex exchange → **Replay the saved requests** → Check the gateway's handling

An assistant asks for a tool, then sends a second request carrying the result. These two
saved Codex requests let tests replay that exchange without relying on whichever client is
installed today. When the client changes, both requests need checking together so that they
still show the same exchange.

## What it is responsible for

Keep the original request structure with its client version. When the client changes, check the
tool request and the follow-up together so the tests still cover the same exchange.

## Main files

- [`codex-0.159.2-tools-call.json`](codex-0.159.2-tools-call.json) supplies the tool request used by the dispatch and delegation tests.
- [`codex-0.159.2-follow-up.json`](codex-0.159.2-follow-up.json) supplies the later request used by the gateway tests.

## How it connects

The gateway and tool call tests read these examples as plain test data and decide for
themselves what the correct outcome should be.

The [gateway test](../gateway.test.ts) and [tool call test](../codex-mcp.test.ts) decide what to
assert. Treat the contents of both files as test data.

See the [test guide](../README.md) for the wider context.

## How to run or test it

Prepare the services described in the [models guide](../../README.md). Run this from the repository
root.

```sh
nice -n 10 npm test -- libs/models/main/test/gateway.test.ts libs/models/main/test/codex-mcp.test.ts
```
