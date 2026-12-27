# Organisation permissions

## What this is

Check current admin access before showing or changing grants and web destinations.
A grant lets a person, team or assistant use a model or tool server.
The website list controls where assistants can connect.
Owners and admins can review these settings and change them.

## Where it fits

This [Admin](../README.md) package runs inside [Server](../../../apps/server/src/server.ts)
and the independent [Admin API listener](../../../apps/admin-api/README.md).
Each host supplies a Fastify instance and services for one customer installation.
[Requests](../requests/README.md) verifies the browser session and passes the current
member id to the operation for each setting.

[People](../../people/README.md) checks the current role.
[Model access](../../protocol/models/access/README.md) checks the grant fields
shared with the model editor and tool catalogue.
The handlers read saved events from NATS JetStream and read lists from PostgreSQL
through [Projections](../../projections/README.md). The Agent Gateway uses the
saved policy later when an assistant requests a call.

The [Admin API tests](../../../apps/admin-api/test/README.md) also exercise a website
change that requires approval through Agent Gateway. The installed routes keep
their existing checks until the services have a private connection.

```mermaid
flowchart LR
  hosts["Server and Admin API"] -.-> admin["libs/admin/permissions<br/>settings operations"]
  admin -.-> requests["libs/admin/requests<br/>browser identity"]
  admin -.-> people["libs/people<br/>admin access"]
  admin -.-> catalogue["libs/tools/catalogue<br/>tool grants"]
  admin -.->|check and save websites| destinations["libs/computers/destinations<br/>web access"]
  admin -.-> log["libs/event-store<br/>NATS JetStream"]
  admin -.-> projections["libs/projections<br/>PostgreSQL lists"]
```

## What it is responsible for

- Register the model, tool and web settings operations with Requests.
- Check current access before showing grants or potential recipients.
- Save a change only when the caller still has authority and the relevant records still match.
- Look up a previous command when a caller loses the reply.

## Processes it handles

**An owner grants access to a model.** The handler checks the member and the intended
recipient. It checks current authority before saving one grant and confirming the result.

**An admin reviews a web settings change.** The handler shows the current domains and
the position of the last change. A stale edit returns a conflict so the admin can
review the new list before saving.

## How to run or test it

Run from the repository root. The first two commands need no running services.
The third needs the [Server test services](../../../apps/server/test/README.md).

```sh
nice -n 10 npm run typecheck -w @opencrane/admin-permissions
nice -n 10 npx vitest run apps/server/test/tools/access/permission-routes.test.ts
nice -n 10 npx vitest run apps/server/test/models/access/model-access.test.ts apps/server/test/tools/integrations/integration-access.test.ts apps/server/test/tools/access/egress-domains.test.ts
```

Use the host's Fastify instance, sign-in settings and membership services.

```ts
import { registerModelAccessRoutes } from '@opencrane/admin-permissions/settings';

registerModelAccessRoutes(app, authConfig, options.modelAccess);
```

## Where to read more

- [Handler contract](README.robot.md) explains retries and access checks.
- [Source guide](src/README.md) maps the settings to their owners.
- [Why NATS JetStream holds the event log](../../../docs/adr/0001-event-store-nats-jetstream.md)
