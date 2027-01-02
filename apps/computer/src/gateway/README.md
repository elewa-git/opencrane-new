# Model and tool requests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Inside an assistant computer](../README.md) › Model and tool requests

**Getting a reply from an assistant**

A turn receives its grant → **Model and tool requests are routed** → The gateway decides where each may go

An assistant may need a model to write an answer or a tool to look something up. While the
turn is authorised, this code passes those requests to the agent gateway. It keeps
permissions, model refusals and waiting tool calls with the turn they belong to.

## What it is responsible for

Keep grants, model refusals and outstanding tool calls attached to the correct turn. The
gateway decides where a request may go.

## Main files

- [proxy.ts](proxy.ts) runs the local proxy for Codex.
- [proxy-control.ts](proxy-control.ts) exchanges grants with the controlling bridge.
- [proxy-requests.ts](proxy-requests.ts) tracks requests so a disconnected turn can cancel them.
- [model-refusals.ts](model-refusals.ts) checks the [Gateway marker](../../../../libs/protocol/gateway/README.md)
  before recording a model access refusal for this turn.
- [Tool permissions](tools/README.md) tie grants and retained calls to their original turn.
- [mcp-proxy.ts](mcp-proxy.ts) checks tool access and keeps approved requests tied to the original caller.

## How it connects

The bridge supplies the active grant, and the Web client uses the same permission checks
when a session requests a page.

The [bridge](../bridge.ts) supplies the active turn grant. The [Web client](../web/README.md)
uses the same permission checks when a session requests a page.

### Business logic

```mermaid
flowchart TD
  decision{"Is the turn authorised?"} -->|Yes| yesPath["Ask the gateway to decide"]
  decision -->|No| noPath["Refuse the request"]
```

- A model refusal is recorded only after its Gateway marker is checked.
- A disconnected turn can have its outstanding requests cancelled.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/gateway/mcp-proxy.test.ts
```
