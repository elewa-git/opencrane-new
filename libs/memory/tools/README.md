# Signed Memory requests

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Memory](../README.md) › Signed Memory requests

**Handling an assistant's Memory request**

Gateway sends the signed call → **Match call to its turn** → Server checks current permission

## What this is

When an assistant asks to recall a fact, Server needs to know that the request is the one
originally signed. This step compares the call with its signed details, including the
thread, scope and body. A changed call stops before any private fact is looked up.

## Where it fits

Server supplies the issuer, public keys and parsed request, then uses a successful match to
continue to the live turn and permission checks.

The [Agent Gateway](../../../apps/agent-gateway/README.md) sends the authorised
call to [Server](../../../apps/server/src/memory/README.md). Server checks
the signature here. [Models](../../models/main/README.md) still checks
the live turn and the member’s rights. The [Computer](../../../apps/computer/README.md)
uses the same turn identifiers when it receives facts.

```mermaid
flowchart LR
  server["apps/server<br/>Memory endpoint"] -.-> requests["libs/memory/tools<br/>signed requests"]
  models["libs/models<br/>turn admission"] -.-> requests
  requests -.-> events["libs/events<br/>tool names and lifetimes"]
  requests -.-> protocol["libs/protocol<br/>tool methods"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the call match its signature?"} -->|Yes| yesPath["Continue to permission checks"]
  decision -->|No| noPath["Stop before any lookup"]
```

- The operation, scope, thread, call and body must all match the signed values, and any
  difference stops the request.
- A valid signature leaves the permission decision open, so the caller still checks the live
  turn and the member's rights.
- Private results are returned once in a structured field, while the plain text channel
  stays empty to avoid a second copy.
- Only approved refusal reasons may leave Server, which keeps underlying errors out of the
  reply.

## What it is responsible for

- Check the signature against the issuer and public keys supplied by Server.
- Match the operation, scope, thread, call and request body to the signed values.
- Keep private replies in one structured field and limit which refusal reasons may leave Server.

## Processes it handles

1. **An assistant recalls a fact.** Server passes the signed token and
   parsed request to the verifier. A different thread, scope or body
   stops the request. A match lets the caller continue to permission checks.
2. **An assistant receives a result.** The tool returns the checked fields
   once. The plain text channel stays empty to avoid copying private text.

## How to run or test it

Run from the repository root. The verifier uses public keys supplied by its
caller. It opens no database connection or network listener.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-tools
nice -n 10 npx vitest run --maxWorkers=1 tests/integration/models/memory/test/memory-context.test.ts
```

A caller can recognise a safe refusal without displaying the underlying error.

```ts
import { MemoryToolRefused } from '@opencrane/memory-tools/tool-context';
import { MemoryToolRefusal } from '@opencrane/memory-tools/tool-reply';

function isUnavailable(error: Error)
{
  return error instanceof MemoryToolRefused && error.message === MemoryToolRefusal.Unavailable;
}
```

## Where to read more

- [Memory](../README.md) explains where the verified request is used to read or change facts.
- [Source guide](src/README.md) lists the checks and reply contract.
- [Implementation guide](README.robot.md) gives the exact claims, limits and integration tests.
- [Memory access](../main/README.md) explains how the caller checks current grants.
