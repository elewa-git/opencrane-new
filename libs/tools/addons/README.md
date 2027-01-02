# Requests for new tools

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Requests for new tools

**Requesting a new tool**

Member describes the missing service → **Record the request and decision** → Lists show the answer

## What this is

A member may need a calendar tool that the organisation does not yet offer. This package
records what they need and why, then records the administrator's answer. The administrator
can choose a reviewed tool that meets the need or explain why the request was declined.

## Where it fits

Server identifies the caller from their session and passes the request or decision here,
where the caller's current role is checked before anything is saved.

The [Server routes](../../../apps/server/src/integrations/requests/addon-requests.ts)
identify the caller from the session. This package runs in Server. It checks
the caller’s current role and records a change in the silo’s event log.
The [request list](../../projections/tools/addons/README.md) can be
rebuilt from that log if PostgreSQL loses the read table.

```mermaid
flowchart LR
  server["Server"] -->|member or administrator| commands["Add-on requests"]
  commands -->|check role| people["People"]
  commands -->|check selected tool| policy["Tool policy"]
  commands -->|one change| log["NATS JetStream"]
  log -->|replay| list["PostgreSQL request list"]
```

### Business logic

- Every request stays tied to its author, and a decision is accepted only while the request
  is open.
- Declining a request requires a reason.
- Accepting requires an existing reviewed service whose review still matches what the
  administrator saw. If the tool changes first, the request stays open for another check.
- A request alone gives nobody access. Registration and publication belong to the catalogue.
- The request list can be rebuilt from the event log if its PostgreSQL table is lost.

## What it is responsible for

Keep the request tied to its author. Before accepting a decision, check
that the request is still open and that the selected tool still has the
review the administrator saw. The [catalogue](../catalogue/README.md)
owns registration and publication. A request alone gives nobody access.

## Processes it handles

When a member asks for a calendar tool, the package records a new request.
A decline needs a reason. To accept, the administrator must select an
existing reviewed service. If the tool changes before the decision is
saved, the request stays open so the administrator can check again.

## How to run or test it

Pass the member ID from the checked session. Use the private event store
and access settings for that member’s silo.

```ts
import { requestAddon } from '@opencrane/tools-addons';

const result = await requestAddon(store, binding, memberId, request);
```

Run the route tests from the repository root. They use NATS and disposable
PostgreSQL and OpenFGA services. OpenFGA checks the caller’s permissions.

```sh
nice -n 10 npm run typecheck -w libs/tools/addons
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/access/addon-requests.test.ts
```

## Where to read more

See [Tools and accounts](../README.md), the [API](../../../docs/api/addon-requests.md),
[command files](src/README.md) and [exact write checks](README.robot.md).
