# Permission handlers

## Registration

[Server](../../../apps/server/src/server.ts) and the
[Admin listener](../../../apps/admin-api/src/permission-setter/listener.ts) call
`registerModelAccessRoutes(app, authConfig, permissions)` from
`@opencrane/admin-permissions/settings`. The options are People’s `GroupOptions`.
Use the event store, database, membership feed and OpenFGA binding for the same silo.
[Requests](../requests/README.robot.md) owns the ten HTTP paths, session and Origin
checks, request sizes and public failure mapping.

## Grants

Import grant commands, candidate queries and saved changes directly from
[`@opencrane/protocol-models-access`](../../protocol/models/access/README.robot.md).

[Model reads](src/models/access-routes.ts) check current admin membership before
validating query fields. The event position and projection checkpoint are separate.
An up-to-date list alone cannot grant permission.

[Model changes](src/models/access-changes.ts) and
[tool changes](src/integrations/access-changes.ts) require the member id resolved
from the browser session. A repeated command must match the original caller, change
and expected sequence. A fresh change checks authority before the conditional append.
A lost result may require looking up the same command id. A missing row does not
prove that an in-flight request failed.

[Tool reads](src/integrations/access-reads.ts) check current admin privileges before
asking [Catalogue](../../tools/catalogue/README.robot.md) to verify a registration.
Editing these settings does not call a tool or a model provider.

Use `@opencrane/admin-permissions/tool-changes` only in the
[personal credential fixture](../../../apps/server/test/support/connections/personal-key.ts).
The dependency checks restrict the handler to that fixture and the settings route.

## Web settings

[The web operations](src/egress/domains.ts) delegate to
[Destinations](../../computers/destinations/README.robot.md). Pass the current member
and the validated command, including the expected sequence. An empty list removes
the organisation's restriction on domain names.

The installed hosts use `registerModelAccessRoutes`. A test listener uses
`registerCheckedWebsiteSettings` with a required Gateway operation. Both
registrations run the same session, origin, silo, member and recovery checks.
Only the website write and its retries require the extra approval. A failed
check cannot fall back to the installed handler. See the
[Admin API tests](../../../apps/admin-api/test/permission-setter.test.ts).

## Verification

Run the [package commands](README.md#how-to-run-or-test-it).
The [route tests](../../../apps/server/test/tools/access/permission-routes.test.ts) use Fastify
in memory. The [model](../../../apps/server/test/models/access/model-access.test.ts),
[tool](../../../apps/server/test/tools/integrations/integration-access.test.ts) and
[web domain](../../../apps/server/test/tools/access/egress-domains.test.ts) tests use the saved
event history. Check the read and event writer inventories with
`nice -n 10 npm run lint:reads` and `nice -n 10 npm run lint:event-writers`.
