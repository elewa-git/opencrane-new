# Permission routes

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Administration](../README.md) › Permission routes

**Checking permission requests**

Check session and any change origin → **Look up the current member** → Pass the request to its operation

## What this is

Before anyone views or edits model grants, tool grants or web destinations, the system must
confirm who is asking. This package registers ten routes, checks the browser session and
identifies the signed-in member. Each setting's operation then checks current privileges.

## Where it fits

This [Admin](../README.md) package checks requests for ten
[permission operations](../permissions/src/models/access-routes.ts).
[Server](../../../apps/server/src/server.ts) and the independent
[Admin API listener](../../../apps/admin-api/README.md) each provide the
connections for one customer installation.
[Auth](../../auth/README.md) checks the browser session. The
[membership feed](../../projections/database/src/pg.ts) looks up the current member
in PostgreSQL using the sign-in provider and account id.

```mermaid
flowchart LR
  server["libs/admin/permissions<br/>settings operations"] -.-> permissions["libs/admin/requests<br/>request checks"]
  hosts["Server and Admin API"] -.-> server
  permissions -.-> auth["libs/auth<br/>session and organisation"]
  permissions -.-> people["libs/people<br/>member access refusals"]
  permissions -.-> models["libs/models<br/>grant conflicts"]
  permissions -->|looks up the member| feed["Membership feed<br/>PostgreSQL"]
```

### Business logic

- Change requests are accepted only from the configured browser origin.
- Private errors stay hidden, but the browser is told to check the original command when a
  change cannot be confirmed.

<details>
<summary>Technical details</summary>

Check who is asking to manage model grants, tool grants and web destinations.
A grant lets a person, group or assistant use a resource. These routes identify the
member asking to see or change a setting. The operation for that setting checks
the member's current privileges.

</details>

## What it is responsible for

- Register ten routes and set limits on the size of each change request.
- Check the caller's session, organisation and installation before looking up membership.
- Tell the browser when a restored installation is still closed to changes.
- Accept changes only from the configured browser origin.
- Pass the current member id to the operation that checks authority and handles the request.
- Hide private errors while showing when a change needs checking.

## Processes it handles

**An admin opens a tool's grants.** The route looks up the member from the
signed-in account. The tool operation checks the member's current role before
reading the grants.

**An owner changes a model grant.** The model operation checks permission before
saving a change. If it cannot confirm the result, the route tells the browser
to check the original command before submitting another change.

## How to run or test it

Run from the repository root. The route tests use Fastify in memory.

```sh
nice -n 10 npm run typecheck -w @opencrane/admin-requests
nice -n 10 npx vitest run libs/admin/requests/test apps/server/test/tools/access/permission-routes.test.ts
```

Supply the host's Fastify instance, sign-in settings, [operations](src/permission-routes.types.ts)
and membership services for the same installation.

```ts
import { registerPermissionRoutes } from '@opencrane/admin-requests';

registerPermissionRoutes(app, config, operations, options);
```

## Where to read more

- [Request contract](README.robot.md) explains the public replies and body limits.
- [Source guide](src/README.md) shows where requests are checked.
- [Tests](test/README.md) show which caller reaches each operation.
- [Why NATS JetStream holds the event log](../../../docs/adr/0001-event-store-nats-jetstream.md)
