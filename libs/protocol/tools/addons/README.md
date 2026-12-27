# Add-on requests and decisions

## What this is

Check requests for new tools and the decisions an administrator can send back.
A member might need a calendar for weekly planning. They can describe the
need without specifying how to install a tool or who can use it.

## Where it fits

The [Web store](../../../../apps/web/state/tools/register/requests/README.md) and
[Server routes](../../../../apps/server/src/integrations/requests/README.md) use
the same paths and checks. This part of [Protocol](../README.md) runs in
memory. [Tools](../../../tools/addons/README.md) checks access and saves
the request or decision in the event log. [Projections](../../../projections/main/src/addon-requests.ts)
builds the lists that Web can read.

```mermaid
flowchart LR
  web["Web<br/>My tools and review queue"] -->|send or read a request| server["Server"]
  web -.-> protocol["Protocol<br/>add-on messages"]
  server -.-> protocol
  server -->|request or decide| tools["Tools<br/>check access"]
  tools -.-> protocol
  tools -->|append| log["Event log"]
  log -->|replay| lists["Projections<br/>request lists"]
  lists -.-> protocol
  protocol -.-> events["Events<br/>request fields"]
```

## What it is responsible for

- Separate the path for a member’s own requests from the administrator’s queue.
- Check the submitted name, purpose, optional link and decision against the saved fields.
- Recognise the visible list, the outcome of a save and a public reason for refusal.

## Processes it handles

An administrator links the calendar request to an existing tool. Web sends
the selected server ID. If the tool review is out of date, Server cannot
confirm that choice. The request stays open. A saved decision does not grant
access or make a tool call.

## How to run or test it

Use the checked result before displaying confirmation.

```ts
import { addonRequestResultSchema } from '@opencrane/protocol-tools-addons';

const result = addonRequestResultSchema.parse({ status: 'appended' });
```

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-tools-addons
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/tools/addons/test
```

## Where to read more

See the [HTTP API](../../../../docs/api/addon-requests.md), [contract details](README.robot.md),
[source guide](src/README.md), [domain map](../../../../docs/architecture/areas.md) and [examples](test/README.md).
