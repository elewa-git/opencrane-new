# Remote tool checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Remote MCP calls](../README.md) › Remote tool checks

**Using a tool in chat**

Dispatcher approves the call → **Contact the remote tool** → Caller records the outcome

An assistant may need a service outside its silo, but that service could return the wrong
reply or repeat a login token. The sender delivers the approved call, then checks that the
reply matches the request and does not expose a private credential.

## What it is responsible for

Reject a call that lacks the required revision declaration. Check that the reply
belongs to the request and can be shown without exposing a private credential.

## Main files

- [Request](../../../protocol/tools/requests/src/request.ts) defines the JSON-RPC version and supported request identifiers.
- [Exchange](exchange.ts) selects the approved request fields and attaches any
  released key to one HTTPS request. For personal delivery, it combines the
  caller's time limits and cancels the pending send on disconnect.
- [Exchange types](exchange.types.ts) name the approved tool, checked address,
  personal delivery limits and outcome callback.
- [Revision](revision.ts) checks the server's declared capability.
- [Reply](reply.ts) compares the identifiers and checks the response.

## How it connects

The dispatcher supplies the saved tool details, checked destination and approved request,
then records the outcome before the agent receives the reply.

[The dispatcher](../../../models/main/src/mcp-dispatch.ts) passes in the saved
discovery data, checked destination and approved request. The [credential checks](../../../secrets/main/src/custody/credential-patterns.ts)
keep copied tokens private. The caller records the outcome before the reply reaches the agent.

### Business logic

- A call is rejected if the server has not declared the required revision.
- A personal request still waiting to be sent is cancelled if the caller disconnects.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) to verify the modules.
