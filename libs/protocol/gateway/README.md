# Agent Gateway refusals

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Protocol](../README.md) › Agent Gateway refusals

**Using a model or tool safely**

Computer sends a request → **Gateway marks a refusal** → Caller explains the denied request

## What this is

A tool can fail with the same status that a permission check returns. Someone trying to
understand the failure needs to know which one happened. This package defines the marker and
safe message that identify a refusal from Agent Gateway.

## Where it fits

The decision handler and the Budget receiver use the same names when they report a denial.
The caller can then recognise the refusal and explain it.

This [Protocol](../README.md) package defines the words used in a refusal.
The [decision handler](../../models/decisions/handler/src/decision.ts) and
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

### Business logic

```mermaid
flowchart TD
  decision{"Does the trusted reply carry the refusal marker?"} -->|Yes| yesPath["Treat it as a Gateway refusal"]
  decision -->|No| noPath["Do not assume Gateway refused it"]
```

- A refused request returns the agreed marker and a safe message, so the caller can tell it
  from an ordinary tool error.
- The marker identifies a refusal when it arrives in a reply from the trusted gateway.
- If the handler cannot confirm that the decision was saved, it reports an unavailable audit
  and issues no permit.
- Public replies leave out internal failures and private request data.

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
