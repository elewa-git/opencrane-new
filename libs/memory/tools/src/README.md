# Signed tool calls and private replies

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Signed Memory requests](../README.md) › Signed tool calls and private replies

**Handling an assistant's Memory request**

Server receives the call → **Verify the signed details** → Caller checks current access

Before Server handles a request for a private fact, it needs to know that a trusted signer
approved that exact request. These files check who signed it, whether it has expired and
whether its details match. They also set the format for private replies and safe refusals.

## What it is responsible for

Check which request the configured issuer signed. The caller still checks the live turn and
the requester’s current permission.

## Main files

- [tool-context.ts](tool-context.ts) checks the issuer, expiry and request fields.
- [issuer.types.ts](issuer.types.ts) describes the issuer and keys supplied by Server.
- [tool-context.types.ts](tool-context.types.ts) describes the signed dispatch and turn.
- [tool-reply.types.ts](tool-reply.types.ts) lists safe refusals and the private reply format.

## How it connects

The Server handler supplies the request and public keys, then uses the verified details when
checking the live turn and permission.

The [Server handler](../../../../apps/server/src/memory/mcp.ts) supplies the request
and public keys. [Models](../../../models/main/README.md) checks the original turn.
[Events](../../../events/README.md) supplies tool names and lifetimes.

### Business logic

- An expired or mismatched request is refused.
- Passing this check shows that the configured issuer signed the request. The caller must
  still check the live turn and the requester's current permission.

<details>
<summary>Technical details</summary>

The [Memory tool package](../README.md) checks the signed request received by Server.

</details>

## How to run or test it

Use the [package tests](../README.robot.md#tests) to check refusal and successful calls.
