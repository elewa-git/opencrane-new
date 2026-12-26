# Permission request contract

## Registration

Import `registerPermissionRoutes` from `@opencrane/admin-requests` and
`PermissionOperations` from `@opencrane/admin-requests/operations`.
Supply Fastify, the Auth configuration, ten
[operations](src/permission-routes.types.ts) and the `GroupOptions` for one
silo. [Permissions](../permissions/src/models/access-routes.ts) supplies all
ten operations. The package opens no port or database connection.

## Restored installations

Use `refuseRestoredWrite(reply)` from `@opencrane/admin-requests/restore` before
dispatching a blocked request. It returns HTTP 503 with status `unavailable` and
reason `restore_read_only`. Each host decides which requests can change state.
Server also blocks sign-in callbacks that exchange a code for a provider account.

## Browser checks

[The registrar](src/permission-routes.ts) marks replies `no-store`. It uses
Auth's `sessionFor` with the current time. A missing session returns 401.
A signed-in request without configured services returns 503.

Check the organisation and require `options.silo === options.binding.silo`.
For POST, require the Origin header to equal the origin of the configured
redirect URI. A mismatch returns 403 before any lookup.

Use `feed.memberId(silo, issuerUrl, session.sub)`. A missing or ambiguous
member returns 403. Pass the member id and original services to the operation.
The operation checks current privileges. A session role cannot authorise a change.

## Paths and body sizes

All paths below start at `/api/org`. Fastify rejects oversized request
bodies with 413 before the handler runs.

| Path | Methods | Maximum POST body in bytes |
| --- | --- | ---: |
| `/models/:modelId/access` | GET, POST | 2048 |
| `/models/:modelId/access/candidates` | GET | |
| `/models/:modelId/access/changes/:commandId` | GET | |
| `/integrations/:serverId/access` | GET | |
| `/integrations/:serverId/access/candidates` | GET | |
| `/integrations/:serverId/access/changes` | POST | 2048 |
| `/integrations/:serverId/access/changes/:commandId` | GET | |
| `/egress/domains` | GET, POST | 32768 |

## Operation failures

- Return 400 `refused` for `BadReadInput` or a Zod error.
- Return 403 `refused` for provider or member refusal, wrong silo or changed authority.
- Return 409 `refused` for a provider or target conflict. Only the latter includes `reason`.
- Return 503 `unknown` for `ChangeUnknown`. Check the original command id before retrying.
- Return 503 `unavailable` for other failures. Leave private details out of the response.

Import the original [grant error classes](../../models/main/src/admission/access-change-errors.ts)
so the same instances are recognised across applications.

## Verification

The [route checks](test/permission-calls.test.ts) exercise all ten callbacks and the
public failures. [Server tests](../../../apps/server/test/tools/access/permission-routes.test.ts)
check cookie selection and request limits. For current roles and event history, run the
[model](../../../apps/server/test/models/access/model-access.test.ts),
[tool](../../../apps/server/test/tools/integrations/integration-access.test.ts) and
[web settings](../../../apps/server/test/tools/access/egress-domains.test.ts) tests.
