# Local tool sender

Deliver the approved request to the installed HTTP receiver in the silo.

## What it is responsible for

Build the request headers from the approved fields and stream the reply once.

## Main files

- [Sender](forward.ts) connects to the installed tool and handles an interrupted reply.
- [Types](forward.types.ts) select the fields the sender needs from the route and admission.

## How it connects

The [dispatcher](../../../models/main/src/mcp-dispatch.ts) checks access before delivery.
[Route headers](../../dispatch/src/route.ts) let the receiver check the tool version.

## How to run or test it

Run the [local delivery checks](../README.md#how-to-run-or-test-it).
