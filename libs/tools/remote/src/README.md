# Remote tool checks

Check what a remote tool promises and what it returns to an assistant.

## What it is responsible for

Reject a call that lacks the required revision declaration. Check that the reply
belongs to the request and can be shown without exposing a private credential.

## Main files

- [Request](../../../protocol/tools/requests/src/request.ts) defines the JSON-RPC version and supported request identifiers.
- [Exchange types](exchange.types.ts) name the approved tool, checked address and outcome callback.
- [Revision](revision.ts) checks the server's declared capability.
- [Reply](reply.ts) compares the identifiers and checks the response.

## How it connects

[The dispatcher](../../../models/main/src/mcp-dispatch.ts) passes in the saved
discovery data, request and reply. The [credential checks](../../../secrets/main/src/custody/credential-patterns.ts)
help keep copied tokens private. These checks never open a connection or record a dispatch.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) to verify the modules.
