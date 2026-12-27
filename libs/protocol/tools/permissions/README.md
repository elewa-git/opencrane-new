# Personal tool settings

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Tool messages](../README.md) › Personal tool settings

**Choosing how an assistant may use a tool**

Read the current choices → **Check the member's change** → Reload the saved setting

## What this is

A member may want an assistant to ask before using one particular tool. Personal settings
let them choose Allow, Ask or Block for a tool on a server. This package checks that choice
and the saved settings shown afterwards.

## Where it fits

Web checks the saved choices it displays, while Server and the tool catalogue check the same
command when a member makes a change.

These [tool messages](../README.md) connect the
[settings store](../../../../apps/web/state/tools/personal/tool-permissions.store.ts)
to the [server route](../../../../apps/server/src/integrations/access/tool-permissions.ts).
The server identifies the member from the session and the server from the route.
The checks run in memory and make no requests of their own.

```mermaid
flowchart LR
  web["Web<br/>personal settings"] -->|read or save| server["Server<br/>personal tool route"]
  web -.-> checks["Protocol<br/>choice and reply"]
  server -.-> checks
  catalogue["Tool catalogue<br/>record a choice"] -.-> checks
  rows["Projections<br/>saved settings"] -.-> checks
  checks -.-> events["Tool events<br/>choice fields"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Has the member chosen?"} -->|Yes| yesPath["Show Allow, Ask or Block"]
  decision -->|No| noPath["Show that no choice is saved"]
```

- A member without a saved choice remains under the organisation's policy.
- Server takes the member from the session and the tool server from the route, so a command
  containing either identity is rejected.
- Every change must carry a command ID and the position in the saved history that the member
  reviewed.
- After a save, Web can reload the list to show the mode and its latest position.
- Passing these checks does not give an assistant permission to run the tool.

## What it is responsible for

- Reject member or server identifiers in the body of a command.
- Require the command id and the sequence the member reviewed.
- Distinguish an unset mode from a saved Allow, Ask or Block choice.

## Processes it handles

The website reads the choices for one server. When the member saves a
change, Server and the tool catalogue check the same command. The website
can then reload the list to show the mode and the latest sequence.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-permissions`
from the root. No running service is needed.

For example, read the list before the member has made a choice.

```ts
import { personalToolPermissionsSchema } from '@opencrane/protocol-tools-permissions';

const settings = personalToolPermissionsSchema.parse({
  rows: [{ toolName: 'lookup', mode: null, sequence: 0 }],
});
```

## Where to read more

Read the [wire fields](README.robot.md), [source guide](src/README.md), [examples](test/README.md)
and [personal tool events](../../../events/tools/permissions/README.md).
