# Personal tool permissions

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Tool events](../README.md) › Personal tool permissions

**Choosing how an assistant uses tools**

Set the administrator's rule → **Save the member's choice** → Check both before a call

## What this is

A member may want an assistant to ask before using a tool, or never use it at all. These
checks save that choice and compare it with the administrator's rule. The stricter of the
two applies to the next call.

## Where it fits

This [tool event package](../README.md) defines what appears in a saved
choice. The [event registry](../records/src/mcp-events.ts) checks each record.
[Projections](../../../projections/tools/permissions/src/tool-permissions.ts) rebuilds
the member's list from the log. [Models](../../../tools/mcp/policy/src/mcp.ts)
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

### Business logic

```mermaid
flowchart TD
  decision{"Does either rule block the tool?"} -->|Yes| yesPath["Block the call"]
  decision -->|No| noPath["Apply the stricter remaining rule"]
```

- Selecting Allow cannot grant access that the administrator has withheld.
- With no personal choice, the administrator's rule applies.
- A saved choice must name the member, server, tool and mode, together with the last change
  the member saw.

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
nice -n 10 npx vitest run libs/events/tools/permissions/test tests/events/contracts/test/registry.test.ts
```

For example, keep the member's stricter choice when the administrator allows a tool.

```ts
import { effectiveToolMode } from '@opencrane/events-tools-permissions';

const mode = effectiveToolMode('allow', 'ask');
```

## Where to read more

Read the [record fields](README.robot.md), [implementation](src/README.md), [examples](test/README.md)
and [browser commands](../../../protocol/tools/permissions/README.md).
