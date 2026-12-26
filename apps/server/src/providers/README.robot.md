# Provider requests

For people, read [README.md](README.md) first.

## Personal ChatGPT link

`GET /api/me/chatgpt` returns only the current member's connection state and
verified email if available. A connected member can also receive a current
[usage reading](../../../../libs/protocol/main/README.robot.md#account-links-and-spending).
The server never includes account IDs, credit IDs or tokens. It omits usage
from writes and callbacks. `POST` accepts `action` set to `start` with `returnTo`
set to `account` or `spending`, or `action` set to `disconnect` alone. A write
needs the session's origin. Both routes require an authenticated session.
The server resolves the member from the session and checks current membership.
Disabled installations report `unavailable`. A transport failure is retryable.

[Models](../../../../libs/models/main/src/admission/chatgpt/plan-client.ts) sends
the signed request to the private models process. The browser cookie stays in Server.
The [message route](../chat/README.robot.md) uses this same client to request a
private plan reference, signing the offer ID with the message details. The chat
context signs a separate `availability` read for the chat model. A trial or tested
plan carries its offer ID and can include a refusal checked against the shared chat
schema. The Models client validates optional usage and removes expired windows
before returning an offer. The account routes accept neither action. The message route accepts only the
reference in the reply and keeps it out of the browser response.

The browser follows the returned OpenAI authorisation link. The registered
`GET /api/me/chatgpt/callback` accepts a code or an error with single-use state.
The models process checks the original member and session. The server redirects
with 303 to a fixed local page, without codes or tokens. Restore mode blocks
the callback and writes. Keep query strings out of proxy and ingress logs.
See [hosted configuration](../../../../libs/models/main/README.robot.md#chatgpt-account-linking).

## Saved provider changes

[Server](routes.ts) passes the provider, command id, member and a ten-second
history deadline to [Models](../../../../libs/models/main/src/selection/providers/provider-change.ts).
Check current administrator access again before sending a 200 or a 404.
A later key change can make a saved verification invalid. Keep that result
separate from the progress of the provider table and of permission updates.

## Verification

`POST /api/org/providers/:providerId/verify` checks reachability or records one
paid model test. A test needs `consent: true`, a model and the current `priceTableId`
from `GET /api/org/models`. A stale tariff returns 409. The call is recorded
before dispatch and priced once usage is known. When recorded charges reach a
limit, the next attempt records `budget_refused` without contacting the provider.

Server signs the command for Agent Gateway at `/providers/verify`. The
[reply contract](../../../../libs/protocol/models/provider-checks/README.robot.md#gateway-verification)
requires the original provider and revision. Invalid replies return 503. Use
the existing command ID to check for a saved change before sending again.

## Chat default

`GET /api/org/providers/:providerId/bindings` returns `chatDefault` for the silo.
It is `null` until a default exists. A saved default gives `position` and, if it
uses another connection, that connection's current `sourceRevision`. The `rows`
list still describes only the requested connection.

`POST /api/org/providers/:providerId/bindings` accepts `select_chat_default` with
`commandId`, `model`, `expectedRevision`, `expectedProviderSequence` and
`expectedBindingSequence`. The last field is zero for a first choice. A move
also supplies `expectedSourceRevision`. Only a move records this revision.
The server takes the default's identity from the signed-in session's
installation. Both this action and a `select` for `silo_default` need a current
reachability pass and a passing model answer. The server checks admin access,
permission on both connections for a move, current positions, the saved key and
the enabled model before appending `provider.model_binding_set`. A write
refusal can name `permission_denied`, `connection_not_ready` or
`model_not_enabled`. HTTP 425 means membership is still being applied and
this attempt saved nothing.

## Pause new calls

`POST /api/org/providers/:providerId/drain` checks the latest saved reachability
and model test results before starting a pause. Both must pass, and at least
one model must be enabled. If the connection is unready, a start with current
positions returns HTTP 403 with `connection_not_ready` and saves nothing.
The [models library](../../../../libs/models/main/README.robot.md#recorded-draining-before-managed-calls)
describes the positions, cancellation and receipt handling.

`POST /api/org/providers/:providerId/switch-on` checks the session and origin,
then the provider id and [switch-on command](../../../../libs/protocol/models/chat-default/src/chat-default.ts).
A malformed command returns HTTP 400 without reading provider history.
[Models](../../../../libs/models/main/src/admission/providers/provider-switch-on.ts)
checks the saved positions, outstanding charges and current permissions before saving a change.

## Retirement preview

`provider.retired` is readable through provider detail and change status. Detail
reports `status: retired` before considering any late check result. The event's
reviewed choices are safe metadata; the key reference and value stay out of the
reply. The POST retirement route remains absent. Existing preview routes still
append nothing and keep their late routine and payer checks.

`GET /api/org/providers/:providerId/dependencies` reads saved provider and
assistant events, then indexed routine progress. It checks current admin and
provider permission after loading. The `no-store` reply has at most 50 bindings
per page. Later pages supply `after` and the returned provider and routine
positions; changed positions refuse.

`POST /api/org/providers/:providerId/dependencies/preview` checks a strict
`{ expectedProviderSequence, choices }` body. Each binding needs one saved
position and an explicit pause or replacement. A replacement needs another
provider, its current revision, a supported priced model, a configured payer
and spending limits, and live grants. Candidate work is limited to 200 checks
and ten seconds; an incomplete check cannot validate a proposal.
Origin and current admin rights are checked. Neither route saves an event,
calls a provider or changes spending. `canRetire` stays false.

A routine checkpoint must cover its event position to prove absence. The route
checks that position again after preparing replacements. Existing
routines have no model binding; safe names, ids and positions appear as
unresolved records. Failed or lagging reads report `unavailable`. Private
instructions, arguments and results never appear.

Focused fixtures: `apps/server/test/models/providers/provider-bindings.test.ts` and
`apps/server/test/models/admission/provider-routine-presence.test.ts`.
