# MCP sending

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [MCP tool decisions](../README.md) › MCP sending


**Sending a tool call after permission is given**

Approver allows one call → **Spend its permit and send the request** → Record what happened

Permission to use a tool and the ability to contact it are held in different places. Approver
decides. This package, used by Agent Gateway, holds the permit and sends the call.

## Where it fits

[Agent Gateway](../../../../apps/agent-gateway/README.md) creates the sender. It gives
[Approver](../../../../apps/approver/README.md) a narrow set of
[permit operations](../dispatch/README.md), which cannot send a request. Web Server's
source does not import this package.

```mermaid
flowchart LR
  gateway["Agent Gateway"] --> sender["MCP sending"]
  approver["Approver"] -.->|types only| permit["Permit operations"]
  sender -.-> permit
  sender -->|reviewed local tools| local["Local sender"]
  sender -->|published remote tools| remote["Remote sender"]
  sender -->|personal account| personal["Personal credential delivery"]
  sender -->|start and outcome| history["Event Store"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the permit unused and access still current?"} -->|Yes| yesPath["Save the start, then send once"]
  decision -->|No| noPath["Refuse without contacting the tool"]
```

- A permit covers one exact request and can be used once.
- The start is saved before the request leaves.
- Access and the published tool list are checked again just before sending.
- A lost reply is recorded as uncertain. The call is never repeated automatically.

## How to run or test it

The [MCP suite](../../../../tests/integration/models/mcp/README.md) needs the
[model test services](../../../models/README.robot.md#run-and-test).

```sh
nice -n 10 npm run typecheck -w libs/tools/mcp/sender
nice -n 10 npx vitest run --maxWorkers=1 tests/integration/models/mcp/test
```

[Source guide](src/README.md) · [Technical guide](README.robot.md)
