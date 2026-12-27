# Signed tool calls and private replies

The [Memory tool package](../README.md) checks the signed request received by Server.

## What it is responsible for

Check which request the configured issuer signed. The caller still checks the live turn and
the requester’s current permission.

## Main files

- [tool-context.ts](tool-context.ts) checks the issuer, expiry and request fields.
- [issuer.types.ts](issuer.types.ts) describes the issuer and keys supplied by Server.
- [tool-context.types.ts](tool-context.types.ts) describes the signed dispatch and turn.
- [tool-reply.types.ts](tool-reply.types.ts) lists safe refusals and the private reply format.

## How it connects

The [Server handler](../../../../apps/server/src/memory/mcp.ts) supplies the request
and public keys. [Models](../../../models/main/README.md) checks the original turn.
[Events](../../../events/README.md) supplies tool names and lifetimes.

## How to run or test it

Use the [package tests](../README.robot.md#tests) to check refusal and successful calls.
