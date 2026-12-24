# Personal tool permissions

## What this is

Check a saved tool choice and apply the stricter of the member and administrator rules.
A member can ask for confirmation or block a call. Selecting Allow cannot
grant access that the administrator has withheld.

## Where it fits

This [tool event package](../README.md) defines what appears in a saved
choice. The [event registry](../../main/src/mcp-events.ts) checks each record.
[Projections](../../../projections/main/src/tool-permissions.ts) rebuilds
the member's list from the log. [Models](../../../models/main/src/mcp.ts)
checks the mode before a tool call. These checks use no database or network.

```mermaid
flowchart LR
  registry["Events<br/>saved records"] -.-> checks["Personal tool permissions<br/>choices and rules"]
  table["Projections<br/>member settings"] -.-> checks
  model["Models<br/>tool calls"] -.-> checks
  catalogue["Tool catalogue<br/>turn preparation"] -.-> checks
  checks -.-> modes["Tool policy<br/>allowed modes"]
  checks -.-> fields["Event fields<br/>member and server IDs"]
```

## What it is responsible for

- Require the member, server, tool, mode and last seen sequence together.
- Preserve a block even when the other rule would allow the tool.
- Keep an administrator's rule in force when a member has made no choice.

## Processes it handles

A member changes a tool setting. The server records the choice for that
member and server. Before the next call, the tool catalogue and Models
compare both rules. A required confirmation still needs separate approval.

## How to run or test it

Run the checks from the repository root without a running installation.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-tools-permissions
nice -n 10 npx vitest run libs/events/tools/permissions/test libs/events/main/test/registry.test.ts
```

For example, keep the member's stricter choice when the administrator allows a tool.

```ts
import { effectiveToolMode } from '@opencrane/events-tools-permissions';

const mode = effectiveToolMode('allow', 'ask');
```

## Where to read more

Read the [record fields](README.robot.md), [implementation](src/README.md), [examples](test/README.md)
and [browser commands](../../../protocol/tools/permissions/README.md).
