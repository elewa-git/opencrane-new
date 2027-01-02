# Add-on requests and decisions

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Tool messages](../README.md) › Add-on requests and decisions

**Requesting a new tool**

Member describes a need → **Check request or decision** → Show the saved outcome

## What this is

A member might need a calendar for weekly planning without knowing how to install one. They
can describe the need, and an administrator can answer it. This package checks the messages
that travel in both directions.

## Where it fits

Web and Server share these checks, Tools checks access and saves the request or decision,
and Projections builds the lists that people read.

The [Web store](../../../../apps/web/state/tools/register/requests/README.md) and
[Server routes](../../../../apps/server/src/integrations/requests/README.md) use
the same paths and checks. This part of [Protocol](../README.md) runs in
memory. [Tools](../../../tools/addons/README.md) checks access and saves
the request or decision in the event log. [Projections](../../../projections/tools/addons/README.md)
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

### Business logic

```mermaid
flowchart TD
  decision{"Is the tool review current?"} -->|Yes| yesPath["Server can confirm the choice"]
  decision -->|No| noPath["Request stays open"]
```

- A member's own requests and the administrator's queue have separate paths.
- The name, purpose, optional link and decision are checked against the saved fields.
- An administrator can link a request to an existing tool, but an out-of-date tool review
  prevents confirmation and leaves the request open.
- A saved decision neither grants access nor makes a tool call.
- A refusal can carry a reason that is safe to show publicly.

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
