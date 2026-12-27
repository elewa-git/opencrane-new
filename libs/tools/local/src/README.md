# Local tool sender

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Local MCP calls](../README.md) › Local tool sender

**Using a tool in chat**

Dispatcher checks access → **Deliver the approved request** → Tool checks its version

An approved request still has to reach the right tool inside the silo. The sender adds the
approved version details, delivers the request and streams the reply back once. Those
details let the tool refuse a request meant for an earlier version.

## What it is responsible for

Build the request headers from the approved fields and stream the reply once.

## Main files

- [Sender](forward.ts) connects to the installed tool and handles an interrupted reply.
- [Types](forward.types.ts) select the fields the sender needs from the route and admission.

## How it connects

The dispatcher calls this sender after checking access, and the receiving tool uses the
route headers to check its version.

The [dispatcher](../../../models/main/src/mcp-dispatch.ts) checks access before delivery.
[Route headers](../../dispatch/src/route.ts) let the receiver check the tool version.

### Business logic

- An interrupted reply is handled here, and the sender makes no second attempt because the
  tool may already have done the work.

## How to run or test it

Run the [local delivery checks](../README.md#how-to-run-or-test-it).
