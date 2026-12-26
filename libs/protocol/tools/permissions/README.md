# Personal tool settings

## What this is

Check a member’s choice for one tool and the saved choices shown in settings.
The member can select a mode for a tool on a server. A missing choice leaves
the organisation's policy in force.

## Where it fits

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
