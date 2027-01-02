# Personal ChatGPT accounts

For people, read [README.md](README.md) first.
See the [Models contracts](../README.robot.md) for related topics and [test setup](../README.robot.md#run-and-test).

## ChatGPT account linking

Import `PersonalPlanOptions` from `@opencrane/models-chatgpt-account-routes/types`.
Supply either the account link alone or the grant store that also owns linking.
The [route types](account-routes/src/route.types.ts) combine those options with the installation issuer.
The [plan client](client/src/plan-client.ts) runs inside Server.
It sends `POST /personal-plan` to the private Agent Gateway command listener.
Check the account, offer or confirmation schema before exposing any reply.
Discard malformed or stale usage on an otherwise valid offer. A malformed
account reply still fails. A confirmation requires a valid message reference.
Keep the cause of a failed confirmation so Server can recognise lost membership.
Bind the command digest to the member and silo. The [gateway route](account-routes/src/route.ts)
uses [the signed value check](../decision-request/src/signed-value.validator.ts)
to preserve the received JSON field order. The account schema may select or
reorder fields, so use the original value for each signature check.
Refuse redirects on the
private request and apply the same 15-second timeout to each attempt.
Cancel unsuccessful replies before reporting lost access or unavailability.
Only a sign-in start can return a redirect to the browser.
Offer lookup and confirmation are separate commands. Bind confirmation to
the selected offer, conversation, turn and chat model.
The [message route](../../../apps/server/src/chat/routes.ts) uses the
original refusal type to distinguish lost permission from an unavailable plan.

`@opencrane/secrets-chatgpt/schema` supplies the required permissions for
sign-in and renewal and the schema for a saved grant. The [grant store](../../secrets/chatgpt/src/credentials.ts)
is exported by `@opencrane/secrets-chatgpt`. Models checks the
registered client, provider replies and the member’s authority.

Leave `CHATGPT_LINK_CONFIG_FILE` unset to disable linking. For hosted use,
[contact OpenAI](https://developers.openai.com/siwc/token-sharing-open-source)
and confirm the registered client has direct plan access. A website identity
registration alone is insufficient. Confirm the granted scopes and resource
with OpenAI before enabling this integration. No live grant was used for local tests.

Mount a private JSON file in the models process with the following fields.
The [registration schema](sign-in/src/registration.ts) determines the
[client type](sign-in/src/provider.types.ts). The provider uses it to
select the token request headers.

| Field | Required value |
| --- | --- |
| `approvedForHostedPlan` | Boolean `true` after OpenAI approval. This flag cannot confer permission. |
| `clientId` | The registered static client ID. |
| `redirectUri` | The public HTTPS origin of this installation followed by `/api/me/chatgpt/callback`. Register that exact URL. |
| `tokenEndpointAuthMethod` | `client_secret_basic` for confidential clients or `none` for public clients. |
| `clientSecret` | The registered secret for a confidential client. Omit for a public client. |
| `directory` | A private absolute path on durable storage dedicated to personal ChatGPT grants. |
| `encryptionKey` | 32 random bytes encoded as standard padded base64. Keep this key separate from the grant files. |

Allow HTTPS to `auth.openai.com`. The process checks the discovery endpoints,
ID token signature, issuer, audience, nonce, state and PKCE. The requested resource
is `https://api.openai.com/v1`. A grant must include `openid`, `offline_access`,
`resource.invoke` and `chatgpt.tokens.use.direct`. Email and profile are requested.
The [reply reader](../../secrets/replies/src/connection-custody-response.ts)
limits discovery, identity keys and token replies to 65,536 bytes each.
Require a string `kty` on each key and pass the remaining JSON fields through
to signature verification. At sign-in, check scopes first. Missing permission means the member declined
access even if the reply omits the tokens. On renewal, keep the existing grant
when the provider sends an unreadable refusal.
Only verified email is displayed. No OAuth token reaches the browser.

Each member has one pending attempt for ten minutes in the active models process.
A restart during sign-in requires a fresh start. The original session, member and
silo must match. Before publishing or removing a grant the process rechecks
membership and saved membership positions. Encrypted files bind the silo,
member, client and callback. Reconnecting requires the same OpenAI subject.
Disconnect removes the local grant. Revoke access in ChatGPT separately.
Keep the key stable across restarts. Losing it requires disconnecting the old
grant and signing in again.

### Reading personal usage

An offline test can pass a fourth argument to `createChatGptGrantsFromFile`.
This reader supplies an existing [Codex snapshot](https://github.com/openai/codex/blob/rust-v0.159.2/codex-rs/app-server-protocol/schema/json/v2/GetAccountRateLimitsResponse.json)
and its original check time in Unix seconds. Check the silo, member and verified
subject against the active connection. Use the named Codex bucket when a map
is present. Otherwise use the single bucket only if unnamed or labelled Codex.
Return only [current windows and reset details](../../protocol/models/chatgpt/README.robot.md).
For a trial or tested offer, the reader also receives the private `consentId`.
Return the ID stored with the snapshot. Models drops readings without the matching ID,
including those from a previous sign-in to the same account. A failed read leaves the offer and link intact.
Never expose credit IDs or calculate counts from the length of a partial list. Status cannot redeem a reset, renew a token or send a turn.

The running service has no approved member usage source configured. It omits
`usage` without looking up the operator's Codex session. A linked account alone
does not prove access to this data.

### Renewing a linked grant

`createChatGptGrantsFromFile` returns `link`, `renew(silo, memberId, fresh)`, `planAvailability`,
`confirmPlan` and `reply`.
They share one store and one write queue per member. `createChatGptLinkFromFile`
returns only `link`. No browser command starts renewal or a reply.

| Rule | Value |
| --- | --- |
| When to renew | The stored access token has 5 minutes or less left. Otherwise the result is `current`. |
| Request | `POST` to the token endpoint with `grant_type=refresh_token`, the stored refresh token, `client_id` and `resource`, using the same client authentication as sign-in. No redirects; 5 second limit. |
| One at a time | Concurrent authorised callers for one member share one request and result. |
| Rotation | The new grant is encrypted, staged under a random name and renamed over the old one. A reply without `refresh_token` keeps the old refresh token. |
| Consent | Each verified sign-in gets a random 32-byte id inside the encrypted grant. Renewal preserves it. Older grants use the SHA-256 digest of the encrypted file until renewal saves that id. Status never writes the file. |
| Stale renewal | Compare the entire grant in the member's write queue. A disconnect or new consent stops a late success or revocation with `stale`, even if all provider fields match. The signed offline request then returns HTTP 403 without a dispatch or reservation. |
| Membership | Each caller runs `fresh` before looking for a renewal. A refusal gives that caller `refused` without affecting other callers. Check access again inside the write queue. For a validated replacement from a signed send, use a new membership check for the same member and silo. Direct renewal and revocation use the original caller's check. |
| Account | If the reply has an ID token, its signature, issuer, audience and age are checked and its `sub` must equal the stored subject. |
| Revoked | HTTP 400 or 401 with `error: invalid_grant`, a reply without the required scopes, or a different `sub`. The grant is kept, marked revoked, and status shows `expired` until the member signs in again. Further renewals return `revoked` without a request. |
| Temporary | Network errors, timeouts, other HTTP errors (including `invalid_client`, 429 and 5xx) and unreadable replies. The stored grant is unchanged; the result is `unavailable`. |
| Results | `renewed` and `current` carry `expiresAt`; `missing`, `revoked`, `stale`, `refused` and `unavailable` carry nothing else. No result includes a token. |
| Logs | Only `{ operation: 'renew', category }` with `category` `unavailable` or `revoked`. No reply body, token or error text is logged. |

A signed send can keep a validated replacement after its two-second turn access
deadline if the original consent is still active and the new membership check passes.
Dispatch still uses the original turn check and returns HTTP 403 after expiry.
Renewal does not route model calls, change who pays, or read plan quotas.

### Offline personal model replies

Only offline tests supply a trusted in-memory Responses provider as the third argument
to `createChatGptGrantsFromFile`. Without it, `reply(silo, memberId, request, fresh)`
returns `unavailable` before renewal. The provider handles a bearer token inside models
and must honour the request's 15-second abort signal. There is no default network sender.

[The request checks](../requests/src/model-request.ts) require streaming and supported local tools.
The personal JSON body sets `store` to `false` and omits `max_output_tokens`. The original
request keeps its output bound for organisation spending checks. Reject a personal body
over 1 MiB before renewal. After renewal, check the caller again before joining the member’s
write queue. In that queue, read and compare the whole grant, then recheck the original turn
and the token expiry. Use the event store’s monotonic clock to set the two-second
deadline. After checking any loaded Memory references, compare the same clock with
that original deadline immediately before sending. A recorded dispatch still prevents
a retry or a switch to company payment.
Release the queue at the start of the request so the member can disconnect while waiting
for a reply. Only the stand-in receives the authenticated POST to `/v1/responses`.

Use `@opencrane/models-chatgpt-link/responses.types` for the
[provider type](link/src/responses.types.ts).
[Request validation](../requests/src/model-request.ts) checks each function parameter
as JSON even when supplied directly. Keep the full item until its completion
event, then check the status, tool kind and allowed fields. The reader and
[stand-in](stand-in-replies/src/stand-in.ts) use the same [event names](../requests/src/response-values.ts).

[The reply reader](link/src/completed-reply.infra.ts) accepts up to 1 MiB of server-sent events
from the stand-in. It joins text deltas and accepts completed function and custom calls
only for tools offered in this request. It checks names, namespaces, call ids and exposed
credentials. The final event must confirm completion for the requested model. A request
for tools alone does not qualify the member’s plan.
A lost or unsafe response gives `uncertain` with no partial text.

For HTTP 429 and 503 the reader accepts up to 32 KiB of JSON. Only the HTTP status and
the exact `error.code` decide the result. An unreadable body supplies no code.

| Responses refusal | Result |
| --- | --- |
| HTTP 429 with `subscription_sharing_usage_limit_exceeded` | `usage_limit` with `manageUsageUrl` set to [Manage usage](https://chatgpt.com/settings/usage). |
| Any other HTTP 429 | `rate_limited` |
| HTTP 503 with `subscription_sharing_usage_unavailable` | `usage_unavailable` |
| Any other HTTP refusal | `uncertain` |

The limit may apply only to this app. The reader reports no percentage or reset time.
It keeps the grant and never repeats the request, changes payer or charges the organisation.
Logs contain only the operation and failure category.

### Offline personal plan admission

A signed `availability` read asks about the current chat model. Only a completed
reply from that model counts as evidence. The test provider keeps the last successful
model and consent id per owner in memory. Restarting clears this evidence. A new
sign-in, disconnect or revocation invalidates it. An access token due for renewal
can still qualify. Only a send may renew it. Without a test provider or a current
grant the result is `{ plan: null }`. Otherwise the plan contains `offerId`,
`tested` and the optional verified email. An unexpired grant can also return
`usage` from the same [personal usage reader](#reading-personal-usage).
When `tested` is false, offer a trial only. The opaque offer ID binds the grant owner, consent ID, model and trial
or tested state.

Keep the last result in memory for the same owner, consent and model. A failed trial
leaves `tested` false. A failed follow-up preserves the previous success.
For either failure, return only the conversation, turn and [reason](../../protocol/models/chatgpt/README.robot.md)
from the dispatched request. A lost or unsafe reply
gives `uncertain`, as does an unrecognised HTTP 503. Neither confirms a plan limit.
A successful reply replaces the proof and clears the failure.

With an in-memory provider, `confirmPlan` checks access and reads the existing grant without
renewing it. It compares the selected offer ID with the grant it read and the
model's test result for that grant. A missing or revoked grant or a changed offer
refuses the selection. For a match, return a separate digest of the grant owner,
consent ID, conversation, turn and model. The owner identifies the registration,
silo and member. The private consent ID stays inside Models. No live transport is enabled.

The [server test](../../../apps/server/test/models/plans/personal-plan-turn.test.ts) uses
[the models process setup](../../../apps/server/src/models/launch/models-route.ts) with a simulated provider.
The Gateway command handler and Approver use the same `chatGptGrants`.
The fixture replaces the HTTP socket with in-memory requests.
Signed linking, the first test message, availability and later replies share that store.
A refused or lost trial leaves the plan hidden. A successful trial makes the plan available
to its owner, including at the organisation's spending limit.

The server signs `action: confirm`, `conversationId`, `turnId`, the current
chat model and the selected `offerId` for `POST /personal-plan`. Models verifies the command digest, member and silo and checks
membership again before and after reading the grant. Only the in-memory provider enables
this action. With only `chatGptLink` the route returns HTTP 503 for confirmation.
The server saves the returned reference on the message and turn.
Models checks that the two references match and verifies the original sender.
An old turn cannot renew a replacement grant. A caller joining a renewal must also
match the returned grant. A personal turn cannot
obtain an organisation permit even before its first dispatch. A monthly limit reached by
reported usage stops the next paid request. Administrative stops still apply to both payers.

[`modelAdmission`](../decisions/model-admission/src/model-admission.procedure.ts) checks the model route, request, verified turn,
requester, assistant and recorded paying group. Linking an account and adding client metadata
cannot switch the payer. Only the organisation routes can release a company credential
and authorise a paid send.

The [computer proxy](../../../apps/computer/src/gateway/proxy.ts) uses the signed turn's
`useChatGptPlan` hint to select `POST /personal/v1/responses` at the gateway.
At startup and after catalogue changes, this route requires the computer JWT and
rewrites the path to `/v1/responses` on the local Models listener. It forwards
the verified computer pass, turn pass and session id with fixed content headers.
It has no AI backend or provider key. Models verifies both passes again.
The [server fixture](../../../tests/fixtures/models-requests/test/private-chat.ts) follows the generated route in
memory. It stops company sends at the paid decision and uses the simulated provider
for personal replies. It does not run the gateway binary.

The [gateway test](../../../apps/server/test/models/plans/personal-plan-memory-gateway.test.ts) runs the
pinned binary. For MCP, Models checks the signed plan choice against the saved turn,
message, member and grant. The ordinary tool and Memory checks still apply. Revoking
the assistant's Memory access stops another read. Only the Models process handles
the personal credential. The simulated provider has no direct route to tools or Memory.

The [in-memory request test](../../../tests/fixtures/models-requests/test/model-request.ts) calls the same
[`decisionHandler`](../decisions/handler/src/decision.ts) that `startDecision` uses. It signs the computer
and turn passes and sends the proxy's `POST /v1/responses` request. Without a personal
provider this route returns 404. With one, it can return only a personal reply.
The same service checks organisation calls at `/authorize` and `/authorize/models/managed`.
It refuses a saved personal turn there before granting any paid permit. Isolated tests
that supply a separate confirmation cannot request paid forwarding at either route.

After private admission the [stand-in](stand-in-replies/src/stand-in.ts) sets
`x-opencrane-payer` to `chatgpt`. It builds a fresh Responses event stream from the
checked text, tool requests and model. It sends no upstream headers, usage estimate or reservation.
On a lost reply it returns HTTP 409 with `status: uncertain` and no partial answer.
Other failures from the reply reader return HTTP 403 with the safe result.
For a provider HTTP 429 the signed request tests check the complete JSON and headers.
Only a confirmed limit includes [Manage usage](https://chatgpt.com/settings/usage).
The provider's message, details and retry time stay private. After the budget actor
restarts, a new request to `/authorize` for the same turn still returns HTTP 403
without a reservation. The original personal dispatch is the only one on record.

The [signed request test](../../../tests/integration/models/chatgpt/test/chatgpt-renewal.test.ts) gives the serialised body
without headers to the [development provider](../../../infra/dev-stack/model-stub.ts).
It checks that the computer receives one complete message for `gpt-6.1-sol` with the
personal payer and no simulated usage report. It opens no listener and does not
exercise the gateway binary, Codex or the browser.

With `provider.managed_calls_enabled` recorded, only an explicit personal message and
matching start can use the simulated subscription. The bridge signs the personal chat
model without a company provider id or binding position. Models checks the active chat
policy before renewal and again before dispatch. The ordinary gateway routes still
require managed claims. A turn bound to a managed provider returns 403 on the personal
route before renewal, reservation or dispatch. In a separate test the ordinary managed
route returns the organisation's test key to the gateway with a reservation for
the same request and provider binding. A missing key returns 403 and a zero budget
returns 402. Neither refusal releases a key or switches to the member's plan.

Only tests without a queued message supply a separate confirmation for a member, silo,
conversation, turn and model. A separate confirmation cannot override a saved message.
For a shared child, read the parent group's creation event once to identify the creator.
The child records who asked for it. Check that requester's permissions, the turn's sharing
class and the creator's active membership. Refuse a mismatch without changing payer.
The personal result stays inside models. It contains the creator id and checked request.
Only a private chat with the creator as requester can use `reply(grants)` in these tests.
Shared chats, managed providers, routines and delegated tasks cannot send through it.

The private reply uses the sign-in store and a copy of the checked request. After renewal,
it checks spending stops and saves `decision.recorded` with reason `chatgpt_plan_allowed`.
The budget actor serialises `budget.call_dispatch_admitted` with Stop. The dispatch uses
`chatgpt-plan` for the unmetered service, the requester as the plan owner and a digest
of the serialised provider body. The saved group still identifies which stops apply.
There is no `budget.reserved` event or organisation charge.

Each decision gets a new request id. The first call id binds the service, silo,
conversation and turn. For a completed tool request, [steps.ts](../decisions/model-admission/src/steps.ts)
records `model.personal_tools_requested` on that decision stream. It records ids, a count
and a digest of the ordered calls. It stores no arguments, results or Memory contents.
The next request must end with those calls and one matching result per call. Its id also
binds the previous dispatch. Concurrent requests compete for the same step. A lost
response, restart or replay gives no extra send. Tools still need their own permission.
After recording dispatch, recheck access and the grant.
A refusal uses up the permission without sending. Reconnecting returns HTTP 403 with
`stale` for the pending request even if the account, tokens, scopes and expiry match.

After a personal dispatch, a new decision without confirmation raises `CallRetryRefused`
before organisation credential access. [The actor](../../budgets/actor/src/actor.ts) checks the saved dispatch
again before reserving a paid call, including after a restart. If a paid reservation was
saved first, [the dispatch check](../../budgets/root/src/root-budget.ts) refuses the personal send. Both
checks match the conversation and turn within the silo. A new turn can use the
organisation budget, and another chat can use the same turn id.

The [two-member test](../../../tests/integration/models/chatgpt/test/chatgpt-renewal.test.ts) uses one actor for both payers.
Without plan consent the second member must obtain a reservation through `grantModelCall`.
The test supplies a usage report for that reservation. Only the second member records
spending, and the next paid call stops at the organisation's monthly limit.
