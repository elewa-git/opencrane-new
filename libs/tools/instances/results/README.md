# Hosted tool results

## What this is

Identify the result of a hosted tool request without opening private instance history.
For example, a member who supplies someone else’s instance ID gets the
same answer as someone who supplies a missing ID.

## Where it fits

The [instance commands](../main/src/commands.ts) check the
caller and the saved run. The [worker checks](../main/src/mcp-instance-observation.ts)
compare a report with the registered worker. Both use the same refusal class
as [Server](../../../../apps/server/src/integrations/instances/instance-routes.ts).
This package has no runtime dependencies, credentials or network connections.

```mermaid
flowchart LR
  server["Server"] -->|Check request| commands["Instance commands"]
  commands -.->|Report the outcome or refusal| result["Hosted tool results"]
  worker["Worker checks"] -.->|Report the outcome or refusal| result
  server -.->|Choose safe reply| result
```

## What it is responsible for

Distinguish a saved change from a change the service cannot yet confirm.
Name the reason for a refusal. Keep the diagnostic message separate from the
public reply. Checking a reference still requires the member or worker checks.

## Processes it handles

A member checks a change after losing a reply. A saved change is confirmed.
If the service cannot establish the outcome, the caller must keep the same
change reference.

An old worker reports on a replacement run. The checked operation reports a
conflict. Server stops the report without sending the internal explanation
back to the worker.

## How to run or test it

From the repository root with [Server test services](../../../../apps/server/README.md)
available, run the compiler and the route tests.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-instances-results
nice -n 10 npx vitest run apps/server/test/tools/installation/mcp-instance-http.test.ts
```

Use the reason to handle a refusal. Keep the error message inside the service.

```ts
import { McpInstanceRefusal, McpInstanceRefused } from '@opencrane/tools-instances-results/refusal';

export function hideReference(error: Error)
{
  return error instanceof McpInstanceRefused && error.reason === McpInstanceRefusal.Reference;
}
```

## Where to read more

See the [source guide](src/README.md), [result contract](README.robot.md)
and [hosted tool instances](../README.md).
