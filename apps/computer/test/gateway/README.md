# Gateway access

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Gateway access

**Checking model and tool access**

Start a turn with grants → **Send model and tool calls** → Confirm refusals stop locally

An assistant may contact a model or tool only while its permission is current. These tests
check that the local gateway links each call to the right turn. A failure could let a
refused request reach a provider, or let one turn use access meant for another.

## What it is responsible for

A local proxy must bind a model or tool call to the right turn. Refused requests must stop
before contacting a provider.

## Main files

- [Streaming a model reply](streaming/README.md)
- [Tool calls](tools/README.md)
- [Mcp proxy](mcp-proxy.test.ts)
- [Model access refusal](model-access-refusal.test.ts)
- [Personal model](personal-model.test.ts)
- [Private proxy](private-proxy.test.ts)
- [Registry forwarder](registry-forwarder.test.ts)

## How it connects

Maintainers use these results to check the gateway code that handles calls before they leave
the Computer.

Follow the checks into [the gateway code](../../src/gateway/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/gateway
```
