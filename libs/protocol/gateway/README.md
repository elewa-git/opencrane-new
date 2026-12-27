# Agent Gateway refusals

## What this is

Identify a permission refusal from Agent Gateway.
A tool can return the same HTTP status as a permission check.
The decision header tells the caller when Gateway refused the request.

## Where it fits

This [Protocol](../README.md) package defines the words used in a refusal.
The [decision handler](../../models/main/src/decision.ts) and
[Budget receiver](../../budgets/writer/src/settlement.ts) use the same names
when reporting a denial. The [audit writer](../../models/decision-audit/README.md)
saves the decision separately. Reading the header needs no access to that writer.

```mermaid
flowchart LR
  decision["Models<br/>permission checks"] -.-> reply["Gateway protocol<br/>refusal fields"]
  receiver["Budget writer<br/>settlement checks"] -.-> reply
  delivery["Tool receiver<br/>permit checks"] -.-> reply
  sender["Local sender<br/>remove untrusted header"] -.-> reply
  computer["Computer<br/>recognise denied requests"] -.-> reply
```

## What it is responsible for

- Name the request ID header that links a refusal to its recorded decision.
- Identify a refusal in a reply from the trusted gateway.
- Keep the public reply free of internal failures and private request data.

## Processes it handles

**A request is refused.** The handler returns the agreed marker and a safe
message. The caller can distinguish the refusal from an ordinary tool error.

**The audit fails.** The handler cannot confirm that it saved a decision.
It returns the separate message for an unavailable audit and issues no permit.

## How to run or test it

Run from the repository root. The Computer tests include a denied request
and a response with the same status but no marker.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-gateway
nice -n 10 npx vitest run apps/computer/test/gateway/model-access-refusal.test.ts
```

Mark a refusal on the private response after the permission check.

```ts
import { DecisionRefusal } from '@opencrane/protocol-gateway/refusal';

response.setHeader(DecisionRefusal.DecisionHeader, DecisionRefusal.Marker);
```

## Where to read more

- [The exact replies](README.robot.md) explain how to recognise a refusal.
- [The source guide](src/README.md) identifies the shared declaration.
- [Why calls go through a gateway](../../../docs/adr/0002-gateway-agentgateway.md) explains who enforces decisions.
