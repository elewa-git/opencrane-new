# Gateway access

Allow model and tool requests only while their grants are current.

## What it is responsible for

A local proxy must bind a model or tool call to the right turn. Refused requests must stop
before contacting a provider.

## Main files

- [Streaming a model reply](streaming/README.md)
- [Approved retry](approved-retry.test.ts)
- [Mcp proxy](mcp-proxy.test.ts)
- [Model access refusal](model-access-refusal.test.ts)
- [Personal model](personal-model.test.ts)
- [Private proxy](private-proxy.test.ts)
- [Registry forwarder](registry-forwarder.test.ts)

## How it connects

Follow the checks into [the gateway code](../../src/gateway/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/gateway
```
