# Model and tool requests

Route the assistant's requests to the agent gateway while a turn is authorised.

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

The [bridge](../bridge.ts) supplies the active turn grant. The [Web client](../web/README.md)
uses the same permission checks when a session requests a page.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/gateway/mcp-proxy.test.ts
```
