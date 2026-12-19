# Models and silo spending

## ChatGPT account linking

Leave `CHATGPT_LINK_CONFIG_FILE` unset to disable linking. For hosted use,
[contact OpenAI](https://developers.openai.com/siwc/token-sharing-open-source)
and confirm the registered client has direct plan access. A website identity
registration alone is insufficient. Confirm the granted scopes and resource
with OpenAI before enabling this integration. No live grant was used for local tests.

Mount a private JSON file in the models process with the following fields.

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
Return only [current windows and reset details](../protocol/README.robot.md#account-links-and-spending).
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

[The request checks](src/model-request.ts) require streaming and supported local tools.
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

[The reply reader](src/chatgpt/responses.ts) accepts up to 1 MiB of server-sent events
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
For either failure, return only the conversation, turn and [reason](../protocol/README.robot.md#public-contract-and-usage)
from the dispatched request. A lost or unsafe reply
gives `uncertain`, as does an unrecognised HTTP 503. Neither confirms a plan limit.
A successful reply replaces the proof and clears the failure.

With an in-memory provider, `confirmPlan` checks access and reads the existing grant without
renewing it. It compares the selected offer ID with the grant it read and the
model's test result for that grant. A missing or revoked grant or a changed offer
refuses the selection. For a match, return a separate digest of the grant owner,
consent ID, conversation, turn and model. The owner identifies the registration,
silo and member. The private consent ID stays inside Models. No live transport is enabled.

The [server test](../../apps/server/test/personal-plan-turn.test.ts) uses
[the models process setup](../../apps/server/src/models-route.ts) with a simulated provider.
It starts one decision service with `chatGptGrants`, replacing only the HTTP socket.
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

[`modelAdmission`](src/decision-context.ts) checks the model route, request, verified turn,
requester, assistant and recorded paying group. Linking an account and adding client metadata
cannot switch the payer. Only the organisation routes can release a company credential
and authorise a paid send.

The [computer proxy](../../apps/computer/src/proxy.ts) uses the signed turn's
`useChatGptPlan` hint to select `POST /personal/v1/responses` at the gateway.
At startup and after catalogue changes, this route requires the computer JWT and
rewrites the path to `/v1/responses` on the local Models listener. It forwards
the verified computer pass, turn pass and session id with fixed content headers.
It has no AI backend or provider key. Models verifies both passes again.
The [server fixture](test/support/private-chat.ts) follows the generated route in
memory. It stops company sends at the paid decision and uses the simulated provider
for personal replies. It does not run the gateway binary.

The [gateway test](../../apps/server/test/personal-plan-memory-gateway.test.ts) runs the
pinned binary. For MCP, Models checks the signed plan choice against the saved turn,
message, member and grant. The ordinary tool and Memory checks still apply. Revoking
the assistant's Memory access stops another read. Only the Models process handles
the personal credential. The simulated provider has no direct route to tools or Memory.

The [in-memory request test](test/support/model-request.ts) calls the same
[`decisionHandler`](src/decision.ts) that `startDecision` uses. It signs the computer
and turn passes and sends the proxy's `POST /v1/responses` request. Without a personal
provider this route returns 404. With one, it can return only a personal reply.
The same service checks organisation calls at `/authorize` and `/authorize/models/managed`.
It refuses a saved personal turn there before granting any paid permit. Isolated tests
that supply a separate confirmation cannot request paid forwarding at either route.

After private admission the [stand-in](src/chatgpt/stand-in.ts) sets
`x-opencrane-payer` to `chatgpt`. It builds a fresh Responses event stream from the
checked text, tool requests and model. It sends no upstream headers, usage estimate or reservation.
On a lost reply it returns HTTP 409 with `status: uncertain` and no partial answer.
Other failures from the reply reader return HTTP 403 with the safe result.
For a provider HTTP 429 the signed request tests check the complete JSON and headers.
Only a confirmed limit includes [Manage usage](https://chatgpt.com/settings/usage).
The provider's message, details and retry time stay private. After the budget actor
restarts, a new request to `/authorize` for the same turn still returns HTTP 403
without a reservation. The original personal dispatch is the only one on record.

The [signed request test](test/chatgpt-renewal.test.ts) gives the serialised body
without headers to the [development provider](../../infra/dev-stack/model-stub.ts).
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
conversation and turn. For a completed tool request, [steps.ts](src/chatgpt/steps.ts)
records `model.personal_tools_requested` on that decision stream. It records ids, a count
and a digest of the ordered calls. It stores no arguments, results or Memory contents.
The next request must end with those calls and one matching result per call. Its id also
binds the previous dispatch. Concurrent requests compete for the same step. A lost
response, restart or replay gives no extra send. Tools still need their own permission.
After recording dispatch, recheck access and the grant.
A refusal uses up the permission without sending. Reconnecting returns HTTP 403 with
`stale` for the pending request even if the account, tokens, scopes and expiry match.

After a personal dispatch, a new decision without confirmation raises `CallRetryRefused`
before organisation credential access. [The actor](src/actor.ts) checks the saved dispatch
again before reserving a paid call, including after a restart. If a paid reservation was
saved first, [the dispatch check](src/root-budget.ts) refuses the personal send. Both
checks match the conversation and turn within the silo. A new turn can use the
organisation budget, and another chat can use the same turn id.

The [two-member test](test/chatgpt-renewal.test.ts) uses one actor for both payers.
Without plan consent the second member must obtain a reservation through `grantModelCall`.
The test supplies a usage report for that reservation. Only the second member records
spending, and the next paid call stops at the organisation's monthly limit.

## Personal tool choices

`setPersonalToolChoice` checks the published tool and the member’s existing tool
grant, then makes one conditional append to a stream for that silo, member, server
and tool. `readPersonalToolChoice` reads only the latest event. Turn offers apply
`effectiveToolMode`; gateway decisions use the same rule through `toolDecision`.
Ask uses the existing exact-action approval flow. Approval cards offer a saved Allow
only when the admin allows the tool and the person's own choice requires Ask.
The personal choice command refuses Allow under admin Ask or Block and checks that
the admin rule did not change before saving. A held call with an approval id still
needs its exact single-use approval after a personal Allow is saved. Later calls
without that id use the current personal choice.

## Access timing

The authority, paying-group, ordinary decision, credential-release and credential-send
checks use `store.clock` for their two-second access limits. The budget actor uses the
same clock for serial admission and the fallback access deadline. These checks retain
their existing two-second write limits. An `InitialMemoryReadStart` value selects the
five-second limit only for initial Memory reads. Those reads retain the caller's earlier
deadline and every saved-position check. The initial server operation remains limited to
ten seconds. Signed Memory tool passes and event appends stay limited to two seconds.
The slow-store regression charges all position reads at 150 ms, including global and
turn positions, and measures an 8,250 ms release. The older two-second read check refuses
that valid release after 3,150 ms. The separate expiry tests cover the five-second read
limit, ordinary two-second checks and earlier caller deadlines.
Other models timing remains on the real clock until its separate
migration. Tests that combine both paths start their manual clock near the real monotonic time.
The actor queue fixture starts on a whole millisecond so its exact sleep assertion
does not depend on floating-point subtraction.
`fixture` accepts `{ clock }` in a named trailing options object after `executionMode`.
The default fixture still uses real time. `accessDeadline` takes named options
`{ clock, checkAccess?, deadline? }`; budget waiting helpers accept a named clock option.

For people, read [README.md](README.md) first.

## Personal chat setup

`chatModelPolicy` checks for a drain or pause and uses `providerModelAvailable`
to check the managed model for setup and personal replies. These checks read no key.
`personalBudgetStatus` distinguishes exhausted organisation funds from an
administrative stop or missing payer. Only the first allows a personal trial or a
tested plan. A receipt, permissions change or provider change can still arrive
between setup and dispatch.

## Saved welcome completion

`welcomeCompletionHandler` lives here so the ops worker and its HTTP fixture
share one typed completion rule. It reads the personal stream before the
two-second access check, verifies the frozen script and exact saved answer,
then checks current membership and the assigned assistant stream. A stable
system command id makes one conditional append of `onboarding.completed`.
Retries read the original outcome. The no-assistant variant uses its verified
saved start; later provisioning does not change its completion. Projection
replay never calls this handler.

`seed-model-grants` also handles `onboarding.completed`. It uses the existing
conditional grant writer to save `mcp_server/memory` and the member’s personal
`memory_read` and `memory_write` grants for that member and their own personal assistant. It checks
saved membership and onboarding completion. A personal assistant created later
gets its grants only after the same checks. Existing grants and revocations win.
Permission replay consumes the saved grants and creates no new ones.

`installMemoryPolicy` saves registration, discovery, review and publication for
the bundled Recall, Remember, Correct and Forget definitions. Installation grants
nobody access by itself. Only these exact definitions and review details accept
the installation system principal. Older Recall-only events remain replayable.
Installation upgrades untouched Recall-only defaults once. It can resume after
interruption and keeps later Block and unpublish choices. The catalogue watcher
renews its five-minute checks from the bundled definitions without a network request.
`readToolPolicy` shares the bounded policy summary used by `confirmCatalogueRenewal`.
It folds saved history once per retained stream, then reads only events after the
saved position. Every event still passes the tool-policy projection checks. Callers
receive a separate copy, with availability checked against the current time.
The watcher reuses this checked history when saving a failed check. Its two-second
recovery limit remains unchanged. Memory tool decisions use the same policy and
registration copy for installation defaults. Managed publications retain their full
gateway binding checks. Tool availability, review, protocol and expiry checks still run.

## Original Ask call status

`readOriginalCallStatus` reads saved approval, decision, dispatch and computer
history before the server's final read-access check. The server asks the original
live computer for a retained-call signal after checking the reader's access.
Eligibility needs one proved non-dispatched permit, the same approval, conversation,
turn, tool, connection, computer id and generation, plus the original saved approval
expiry. A failed live read leaves retry unknown. A lost or replaced computer and an
ended turn report ended. The signal carries no call bytes and never authorises a send.
After `approval.retry_requested`, the gateway requires the original approval id on
the replacement request. The held proxy supplies it with the retained bytes. A new
message cannot consume that permit, even if its reviewed arguments match.

## Provider retirement preview

`provider.retired` now stops new managed decisions at initial provider history
and at the final provider-stream check. The latter reads saved events directly,
so a lagging provider projection cannot admit a call. An already admitted call
keeps its original reservation and settlement. Routing summaries apply reviewed
pauses and replacements for future turns. Provider configuration and new checks
refuse retired connections; late check results still record their actual outcome.
The retirement POST remains closed. The preview still checks late routine and
payer changes and appends nothing.

`providerRetirementPreview` reuses provider event inventory, checked assistant
history and indexed routine presence. It appends nothing. Old routine records
have no model binding, so they keep the review incomplete. Replacements need
current connection readiness, price, a configured personal payer, positive
daily and monthly limits, and the personal owner's and assistant's saved and
live model grants. Shared audiences are unproved and offer pause only. Each
preview checks at most 200 candidate or owner steps within ten seconds. It
marks assistant dependencies unavailable if that work is incomplete. Pages
carry provider and routine positions. Routine absence is checked again after
candidate work. Current admin access is checked again before the reply. The
retirement command remains later work.

## Private company OAuth preparation (Part of #50)

`prepareCompanyOAuthAttempt` is internal, with no route or package export. Trusted
context supplies the silo and admin custodian; strict input names a new profile,
installation, registration and opt-in revisions. The session supplies its digest and
current membership revision. History and configuration load before one admin permission
decision, including when preparation fails. Saved removal and demotion retain
`MemberAccessRefused`, including when a later position read would fail. An existing
profile cannot be replaced through preparation.

`prepareOAuthAttempt` accepts company context only through its explicit company variant.
Personal input remains strict. A typed company operation key binds silo and change reference;
changed custodians, sessions or targets cannot recover it or stage a second copy.
Custody binds company ownership without a member userId, the exact configuration,
reviewed scopes and admission revisions. It reuses immutable PKCE S256, state and nonce,
with pinned UID/version and a ten-minute expiry. A lost preparation reply recovers the
same copy; a lost create reply without pinned identity stays unknown.

After staging, the helper compares the admitted membership positions, profile,
opt-in and current configuration. It reloads the server policy and catalogue evidence.
An unchanged catalogue renewal is allowed; policy changes or unavailable evidence refuse
preparation. Concurrent events repeat these checks within the original two-second final
deadline. The final awaited read cannot extend attempt expiry. Recovery one millisecond before expiry is allowed; recovery at expiry refuses.
Only safe internal metadata returns. No provider call, event append, selection or
release occurs. Company start/URL, callback, exchange, activation and transfer remain
later work. Personal refresh/revoke and exact deletion retain their existing contracts.
No event/API field or dependency was added; protected security and authority tests are unchanged.
Fresh-install and live provider qualification: NOT RUN.

## Verified OAuth selection (Part of #50)

`changeConnectionSelection` optionally takes a trusted configuration loader. OAuth
selection stays unavailable without it. New choices require the current profile revision.
`readConnectionSelection` takes the same loader and an optional tool name for internal
eligibility checks. It checks that exact reviewed tool against the typed scope map and
actual saved scopes. It returns verified status, selection sequence, profile id, current
profile revision and generation only. My tools sets `requireGrant` so an empty
selection still checks the member's current tool grant. The read creates no
permit or approval.

The original selected revision pins the account. Valid same-account refresh preserves
that choice, while returned generation and revision advance. Old approvals cannot gain
release through this path: the bearer fold and release helper still refuse OAuth.
Changed configuration or policy requires reconsent. Expiry, removal, revoke, admin block,
clear and mismatched account evidence refuse. Receipt recovery confirms only the past save.
History loads before access. Reads check permission once, then compare selection, profile
and control positions, current policy and configuration. An unchanged catalogue renewal
does not refuse the read. Writes keep exact position checks inside the conditional append.
Selection and grant history failures wait for the membership decision. Saved direct and
team grants determine refusal even before OpenFGA applies a revocation. Established
refusals survive later receipt failures. No conversation
is read or watched. Tests use disposable NATS, PostgreSQL and OpenFGA with saved OAuth
fixture events. Replay performs no custody or provider work. Injector, authenticated turn
binding, final permit wiring, company OAuth and live qualification remain NOT RUN.

## OAuth recovery tests under load

The seven callback, refresh-start and refresh-claim duplicate-expiry cases in
`test/connection-custody.test.ts` each use a fresh NATS fixture. They set its duplicate
window to 100 ms before publishing any event. Other cases keep the shared broker and
its normal 120-second window. Test cleanup restores that shared broker and closes the
temporary one, including after a failure.

NATS 2.15.0 can wake its duplicate cleanup timer before updating the duration it reads.
Changing the window while message IDs are already recorded can therefore keep the
old timer delay. The source shows the [timer reset before the duration update](https://github.com/nats-io/nats-server/blob/v2.15.0/server/stream.go#L2776-L2781)
and the [later duration update](https://github.com/nats-io/nats-server/blob/v2.15.0/server/stream.go#L2959-L2962).
Preparing an empty broker avoids that race.

The existing 15-second poll still proves expiry by publishing the original event ID
on a separate test stream. The original connection history must stay unchanged.
Both refresh references must recover the same receipt, and claim copies and restart
must remain unable to send. The checks still require one saved start or claim, the
same private copies and no further provider requests. No deadline is extended.

## Decision dependency failures

The gateway authorisation endpoint returns HTTP 503 and the fixed message
`Decision service unavailable` for recognised NATS outages and timeouts,
`Current authority unavailable`, `Authority snapshot expired`, and unavailable
budget appends or writers. The response includes the request id but no
`x-opencrane-decision: refused`, reservation or tool permit header.
An audit failure returns HTTP 503 unless access or routine execution has already
been refused. Confirmed refusals keep HTTP 403 even if saving the deny audit fails.
No deadline is extended,
failed call is sent, or uncertain call is closed by this response change.

Membership and receipt checks preserve OpenFGA's unavailable status. A confirmed
missing receipt still stops the request, even when another receipt check fails first
or finishes in another batch. Inactive assistants are refused before receipt checks.
Confirmed membership or resource denials remain HTTP 403. Budget exhaustion remains HTTP 402. The same request can succeed
after recovery only by passing the normal access and spending checks again.

The ordinary MCP dispatch path prepares saved authority history and immutable
projection receipts before joining the shared budget writer queue. Personal-key
calls also prepare credential evidence there. Each preparation belongs to one
single-use permit. A personal call bounds queue waiting by the unused permit
lifetime, then starts the writer's two-second deadline after admission. A call
requiring no personal key retains its original access deadline through preparation,
queueing and sending; preparation never renews its permit.

The live checks keep prepared access-stream positions, current IAM permissions,
turn activity, memory, revocation, admin disable and conditional appends. Another
person's admission can advance the server stream without changing those rights.
The credential broker checks prepared positions again after private material reads.
A permission outage or changed grant still refuses the send. No receipt or authority
result is reused across requests. The dispatch tests retain real 400 ms receipt
work for personal and no-key calls. A separate test revokes a grant during the
budget queue wait.

`decision-refusal.test.ts` injects failures at event-store reads and budget writes,
and forwards real OpenFGA traffic through a local proxy that can return errors or
delay selected permission checks. It checks 503, absent permits, unchanged spending,
recovery to 200 and a saved member removal returning 403. Cold-history tests now
require 503 when their deliberately paused read expires; their access, money and
read-volume assertions remain in place. The authority suites are unchanged.

`decision-precedence.test.ts` keeps the permission outage active while testing
missing team-removal receipts, both response orders and a later receipt batch,
silo mismatch, inactive assistants and mixed permission denial/outage results.
It also checks that a member removal stays refused when saving the deny audit fails.
The budget retry test leaves an uncertain append unresolved, and the MCP test
requires no permit when the access dependency is unavailable.

The shared history/access request timeout returns exactly HTTP 503. The design in
`plan.md` requires an unreadable context to stop the call; it does not prescribe 403.
The engineering standard distinguishes unavailable dependencies from rejected input.
A timeout establishes no access denial, so it reports unavailable. Both model and MCP
timeout tests retain their no-reservation and no-send assertions. History still loads
before the short access check, and neither deadline nor watched stream changes.

The gateway's delayed-grant tests also require 503 when their 2,200 ms pause prevents
the grant read from completing before the original deadline. This includes a revocation
saved during that pause: the decision has not read it before timing out. A revocation
read within the deadline still requires 403. Both cases retain the exact send and
reservation counts. The server's IAM-outage integration case requires 503 at decision
admission; its later dispatch refusal and saved no-send evidence remain unchanged.

The managed provider-history timeout also requires 503. Its ten-second read limit
expires before access is checked, so it establishes no refusal. The test keeps the
exact time limits, zero reservations, zero reserved and spent cents, and no provider call.

## Local OAuth revocation (Part of #50)

PR 11a is split at the saved local revocation to stay below about 600 changed lines.
`revokePersonalOAuth` is exported for the authenticated personal profile revoke route.
It records local revocation under the profile lock and has no replay reaction.
The authenticated actor must own the personal profile; an admin cannot revoke another
member's personal account. Company OAuth accounts and their admin command remain later work.

Input names the user, server, installation, profile, change reference, saved generation
and that generation's activation position. Refresh start and claim records may follow
that position without making the request stale. A replacement generation does make it stale.
The shared profile lock covers preparation, one current membership decision, conditional
`connection.revoked` append and exact readback. Only small membership and ownership
streams enter the two-second access check. Target failures wait until after that decision.
An established `MemberAccessRefused` survives a later database release failure.

The event id derives from the saved generation's operation id. Competing references,
duplicates and recovery after a lost append reply return the original receipt, without
another event. Recovery checks the preceding OAuth generation and exact revoke identity
and payload. Receipts include only status, sequence, generation, original change reference
and `callsAvailable: false`. Other errors use the fixed `OAuth revoke unavailable` message.

The existing fold invalidates the account and its refresh claim. A worker waiting for the
same lock sees the revoke before it can send or save a replacement. A provider request
already sent before the revoke is not undone. The bearer cleanup handler acknowledges
OAuth revocations without deleting. Maintenance keeps OAuth generations and replies
for the explicit worker below. It deletes only access-only copies whose saved expiry
has passed.

Company handling, HTTP, automatic refresh/revoke scheduling and governed use remain
NOT IMPLEMENTED.
Fresh-install qualification and the full root suite are NOT RUN.

## Provider revocation and token retirement (Part of #50)

`finishPersonalOAuthRevoke` is a private worker, without a route, package export or replay
reaction. Trusted code supplies the silo and original revoke input after the local command.
It revalidates that saved revoke under the shared profile lock. The saved event alone
permits the provider request and deletion; current membership is irrelevant to cleanup.
The member command still refuses removed and other members without exposing the account.

Operator configuration may include `revocationEndpoint`; the saved configuration digest
binds it with the provider and client. Missing or changed settings prevent sending.
Before sending, the worker resolves the exact private reply for any claimed refresh.
It checks the reply against the saved account using the refresh verifier. A send without
a recoverable reply stays unknown; a claim that never sent uses the saved generation.
The existing transport sends the newest refresh token, the current access token and
each distinct unexpired older access token. It includes access-only copies retained
after refresh and a verified but unsaved refresh reply. Missing private material for an unexpired
generation refuses completion; local absence never proves provider invalidation.
Each token has its own request. Rotating or revoking a refresh token need not invalidate
access tokens. The transport keeps address, TLS, redirect, five-second and byte limits.
Revocation accepts HTTP 200, including an empty body without a content type. Response
bodies are discarded. Token exchange still requires its JSON response and token checks.

The private journal flushes one marker before the group of token requests and retains
confirmed success only after all requests succeed. Duplicates and restart recover that status. A lost HTTP reply without a saved result stays `unknown`
and never resends. No provider error or token enters events, logs, results or the journal.
These private records describe an external attempt; the event remains business authority.

Regardless of provider outcome, the worker scans authenticated custody pages and retires
all personal copies for that silo, member, server and profile whose preparation precedes
the revoke. This includes all generations, consent material and saved refresh replies.
Later preparations and other profiles or silos remain untouched. Exact saved UID/version
checks and deletion markers protect removal and block ordinary reads during interrupted
deletion. Only the private revocation reader can read a retained generation after deletion
has started, so its still-valid access token can also be revoked.
Retries finish deletion after member removal. Missing identity evidence, damaged copies
or incomplete pages keep the outcome unknown; they never count as completed retirement.
`completed` means provider confirmation and local deletion; `unknown` grants no access.
Neither result is a member-facing receipt. No new event or dependency is introduced.

## Saving an OAuth refresh (Part of #50)

`savePersonalOAuthRefresh` is internal, with no route or package export. It calls the
existing one-send worker and uses only its private, verified evidence. The profile lock
covers duplicate receipt recovery, staging and one conditional `connection.refreshed`
append. Publication checks current membership, profile, configuration, server policy,
admin block, claim deadline and reply expiry. Private reads precede short access checks.

`personalOAuthRefresh` is the exported live caller. It reads the current personal
choice and profile through the existing incremental stream reader. It checks the
member’s current tool grant and skips a choice changed while waiting for the lock.
It reads and claims under the profile lock, releases the database connection before
calling the provider, then saves under the same profile lock. The saved claim permits
one provider request. Access and generation checks still run before saving.
It never reads a browser cookie or starts a company refresh.

`oauthPolicyCurrent` accepts the configured personal revision or its still-current,
acknowledged publication. A failed catalogue check still invalidates old approvals.
Once unchanged evidence returns, the same reviewed tools can use their existing consent.
Real policy edits clear that publication revision and require current OAuth settings.
Company preparation retains its exact revision check.

Status readers may set `includeExpiredOAuth` to describe an otherwise current OAuth
account with saved `refreshable: true` evidence as `refresh_required`. This result permits
no tool offer or credential release.
My tools still shows Connected, and chat shows no missing-key notice while renewal is
expected. Pending refreshes and revoked accounts remain unavailable. Status reads
neither load private tokens nor contact the provider. Consent records `refreshable`
from the private provider reply. An access-only account, or an older account without
this evidence, becomes unavailable at expiry and offers Reconnect. A temporary private
storage failure does not change that saved evidence.

The fold accepts a replacement only after its matching refresh start and claim. It keeps
the account and scopes, advances exactly one generation and permits the existing verified selection and credential release checks. Recovery reads exact saved history before expired private replies, checks
current membership once and returns the original sequence and generation. It never sends.

After a confirmed save, custody first keeps the prior access token alone in an immutable
private copy until its saved expiry. Its deterministic attempt id binds the original
generation; its private contents contain no refresh token or identity reply. Custody then
removes the prior generation and its earlier reply using exact UID/version preconditions.
Deletion markers refuse further private reads, including
while deletion is interrupted. Retries finish removal without saving again. A failed
removal returns `unknown`; the saved event remains the truth. Recovery completes retirement
before checking current membership for the receipt. The saved replacement alone authorises
deletion, so removing the member cannot leave the old copies readable. Removed members
still receive `unknown` and cannot start an attempt or save a new generation.
The existing startup and periodic maintenance scan checks these access-only copies
under the profile lock. It derives their exact private stage and expiry from accepted
account events, then retires expired copies with pinned UID/version checks. It retains
unexpired, changed or unproved copies and retries interrupted deletion after restart,
including after member removal. It does not send to the provider or append an event.
The trusted `personalOAuthRefresh` caller starts these commands before chat turns and
tool-call authorisation. Fresh accounts skip renewal locks. Due accounts claim under
the profile lock, release it before the provider request and save under that lock.
A competing caller reads the saved attempt or replacement and cannot send it again.
Revoke scheduling remains outside this process.

Own checks after the member-removal fix: PASS lint (including Knip), typecheck,
catalogue and changelog. The first broad run was FAIL: 988 tests passed and one existing
refresh-start test timed out waiting for broker duplicate expiry. That case passed on an
isolated rerun without changes. The second broad run was PASS: all 529 custody, bearer,
OAuth transport and identity tests. The unchanged 460 security-rules tests passed once.
Both broad runs include refresh saving and connection reconciliation.

Test-only commit `e71e8ea23` first reproduced both old copies remaining after a lost save
reply and member removal. The companion access test passed. Both new tests passed after
the fix and in both broad runs. Tests used the supplied PostgreSQL test service with
isolated databases, disposable NATS and OpenFGA, private custody and a local TLS provider,
with `nice -n 10` and one worker.
The full root suite and fresh-install live qualification were NOT RUN.

## One private OAuth refresh send (Part of #50)

PR 10c is split at verified private reply recovery to keep the change below about
600 lines. `exchangePersonalOAuthRefresh` has no route, package export or replay
reaction. It consumes the original live refresh claim once, takes the profile lock,
reads the exact generation UID/version and checks current owner access and settings.
The existing durable send marker permits one fixed refresh grant. The worker releases
the lock and its database connection before calling the guarded HTTPS transport.
Copies, duplicates, races and restart cannot grant another send.

The worker retains a received reply in immutable private custody even if access changes
while the provider is replying. Lost staging replies recover the pinned UID/version.
A lost provider reply with no saved result stays unknown and never resends. The saved
claim's 60-second deadline is never extended. History and private reads finish before
short access checks. Checks repeat after marker flush, DNS and final private recovery.
No conversation stream enters those checks.

The shared RS256 verifier checks issuer, audience, authorised party and signed lifetime.
Refresh does not read expired consent or require its nonce. The worker additionally
requires the saved issuer/subject, identical scope list, a different refresh token and
an explicit access lifetime from one second to one day. Lifetime counts from the saved
claim, with signed expiry as an additional limit. Only `verified`, the claim sequence
and `callsAvailable: false` leave the worker; failures return fixed `unknown`.

The save command above now handles replacement generations and retirement. The exchange
worker itself appends no event and grants no credential use. Revoke, governed use and
failure/reconsent workflows remain out of scope.
Live provider and fresh-install qualification: NOT RUN.

Own checks on 27 October 2026: PASS for lint (including Knip), typecheck, event catalogue
and changelog. PASS for 930 tests across custody, provider transport, identity and unchanged
security rules, then all 419 custody tests again. These include 36 new refresh cases.
After allowing a recovery caller to reach the lock before the sender, the race case passed
twice more and its file passed lint. Tests used disposable PostgreSQL, NATS, OpenFGA,
private custody and a local TLS provider, with `nice -n 10` and one Vitest worker.
The first test-only commit (`a4b3a1cce`) failed on the missing worker, as intended.
The full root suite was NOT RUN. That slice left N+1 saving and old-token retirement to the save command above.

## Internal OAuth refresh claim (Part of #50)

This is the first part of PR 10b, split to stay below about 600 changed lines.
`claimPersonalOAuthRefresh` claims an existing refresh attempt once. It has no route
or package export. The profile lock covers history, exact private generation checks,
one conditional append and exact readback. The event names the original attempt,
current generation reference and UID/version, and one freshly generated worker id.
The preceding start already binds generation, configuration and actual scopes.

Only the original frozen in-memory result enters `takePersonalOAuthRefreshClaim`,
and it can be consumed once. Copies, start/join receipts, restart and event replay
cannot grant permission. A returned unavailable append result can be resolved by exact
readback for this invocation. A thrown append error leaves the claim unavailable;
retries never append another claim, even after broker deduplication expires.

Claim preparation fixes a 60-second expiry before private reads. Its saved timestamp
and `appendUntil` keep that limit. Final checks run after private reads and lock release;
no expired consent or identity nonce is read. History precedes the two-second access
check. Membership, profile, configuration, policy and admin blocks are rechecked at
publication and before returning the live result. Unrelated activity does not refuse it.
Replay retains the generation, attempt and claim without external effects.

The refresh worker above adds transport, durable send marking, response retention and
replacement validation. The save command above handles N+1 publication. The existing
consent worker cannot consume refresh claims. The refresh worker has no runtime caller.
Initial consent accounts can be selected and used; refresh and reconnect remain later work.
Live refresh and fresh-install qualification: NOT RUN.

Own checks on 27 October 2026: PASS for lint, typecheck, catalogue, Knip and changelog.
PASS for 1,205 custody, bearer and event-contract tests, including unchanged security
rules. All 34 new claim/join cases and 41 bearer cases passed again. The three claim
race/lost-reply cases also passed after correcting the test double to return the
store's real unavailable status. The initial test-only commit failed on the missing
claim functions, as intended. Tests used disposable services, a fresh PostgreSQL
container, `nice -n 10` and one Vitest worker. The full root suite was not run.

Rebased onto `127eeda1a` after those full checks. The OAuth code and tests did not
change. The shared guides retain both routine-budget and OAuth descriptions.
Post-rebase checks: PASS for affected-package lint/typecheck, documentation, catalogue,
Knip and changelog; PASS for all 34 claim cases and 822 bearer/event-contract tests.

## Internal OAuth refresh start (Part of #50)

`startPersonalOAuthRefresh` starts or joins one attempt within 60 seconds of expiry.
The runtime refresh caller uses it without adding a public route. The shared profile lock covers history, private
availability, append and readback. One conditional `connection.refresh_started`
append chooses the attempt. Its exact saved receipt serves competing change references
and retries beyond broker deduplication, including a lost reply. Changed bindings refuse.
The receipt grants no send or credential use. The runtime caller claims and saves the
replacement separately; reads and replay never start this process.

Confirmation now saves a configuration digest from verified evidence. Old confirmations
without it remain readable but cannot refresh. Custody checks exact generation UID/version
and private authentication, returning only refresh availability. History and private reads
finish before the original two-second access check. Membership, policy, configuration,
profile position and admin block are checked again at publication. No conversation is watched.
Replay retains account, generation and attempt; OAuth stays unavailable to bearer paths.
The consent worker remains separate. Start/join fixtures send once to establish consent
and zero additional requests for refresh. Live refresh and fresh-install qualification: NOT RUN.

Own checks: PASS for typecheck and catalogue; 848 targeted tests including unchanged
security rules, then 390 custody/bearer tests and all 35 refresh cases again after the
final fixture additions. The 321 generated event-schema and registry tests also pass.
Runs use `nice -n 10`, one Vitest worker and the supplied `PG_TEST_URL`. No root suite ran.

## First OAuth account confirmation (P3-9 PR 9d; Part of #50)

`confirmPersonalOAuth` is called by the authenticated personal sign-in routes after
private identity verification. It has no replay reaction.
The original frozen verified worker result plus explicit `true` confirmation is required
for a new activation. Copies, unsigned results and another attempt cannot activate it.
The worker keeps private bindings in a WeakMap. Restart recovers and verifies the saved
reply again, without another exchange, to obtain a new confirmation result.

The shared profile lock covers history, exact attempt/reply UID/version reads, signature
verification, generation staging and one conditional `connection.created` append. The
command derives the account from signed evidence and requires explicit `scope` and
`expires_in` in the private reply. Expiry counts from the earlier saved claim time, so
recovery cannot extend it. Missing lifetime or scopes refuse activation. The full reply
is staged unchanged as generation 1. No token value or material-derived digest is public.
Current membership, settings, policy and admin blocks are rechecked at publication,
inside the original two-second deadline. A changed verification key refuses recovery.
The native conditional append receives the stable log position from that check and
the same deadline, also bounded by token expiry. It does not start a second access
snapshot inside the append. A later event still refuses the write.

The fold accepts exactly consent, callback claim and first activation in that order.
It retains the exact generation references but reports `unavailable`, keeping bearer
selection, rotation and release closed. Existing bearer and legacy folds remain unchanged.
Original receipts return `saved`, generation 1 and `callsAvailable: false`; current owner
membership is checked once. Receipt recovery precedes expired consent reads and performs
no staging or exchange. It confirms a past save, never present permission to use it.
The [personal OAuth API](../../docs/api/personal-oauth.md) supplies browser consent,
account selection and local revoke. Refresh and reconnect remain later work.
Live: NOT RUN.

## Signed identity from private custody (P3-9 PR 9c; Part of #50)

`oauth-identity.ts` verifies the identity in the exact saved response using installed
MIT-licensed `jose`. The shared credential filter rejects account subjects and scopes
that copy access, refresh or ID tokens, including encoded text and copied fragments.
These public fields are checked before account confirmation can save an event.
Trusted operator configuration may supply `identityVerification`:
`algorithm: RS256` and `publicKey`, a PEM SPKI public key of at most 8,192 characters.
The full configuration already enters the consent attempt digest. Changing the key,
algorithm or another setting invalidates that attempt. No discovery or key URL is fetched.
There is no new runtime setting loader, route, store, event or package export.

New private attempts contain a separate random 32-byte nonce. The approved consent URL
includes it; events and status replies do not. Recovery reads the original nonce and
response with their exact UID/version. The verifier requires the signed issuer, client
audience, matching nonce, non-empty printable ASCII subject (at most 255 characters),
issued-at and expiry. It rejects future issued-at/not-before and expired identities.
Multiple audiences require the configured client as authorised party; any supplied
party must match. Only RS256 is supported. Returned names and URLs are never trusted.

The internal worker returns `unconfirmed` with optional `verifiedIdentity: { issuer, subject }`.
This is evidence for later confirmation, not permission to activate or use an account.
Older attempts without a nonce or verification configuration remain unconfirmed without
identity evidence. Invalid or missing identity with both requirements present returns
only `unknown`. Raw replies remain unchanged in custody. Verification and dependency
errors discard private values and attached causes. Access, configuration and attempt
expiry are checked again after verification. Identity expiry is checked once more
after those waits, before returning evidence. Restart verifies the same saved response
without another provider send. Uncertain custody stays unknown.

`oauth-identity.test.ts` covers signatures, claims, algorithms, authorised party, legacy
attempts and safe errors. `connection-custody.test.ts` uses the real callback/exchange
with a signed local provider, exact recovery, nonce privacy and final-read faults.
Each consent test uses a separate server record so its history does not include earlier cases.
The confirmation above saves a first generation. Selection, reconnect, refresh generation saving,
revoke and governed use remain later work. Live provider and fresh-install qualification: NOT RUN.

## Private provider transport (P3-9 PR 9a, first part; Part of #50)

Base includes PR 8c merge `a7fd07f60b21d3b0c584dff4490ca058f6dd90e3`.
This is the transport part of the requested exchange, split to keep the change below
about 600 lines. `oauth-exchange.ts` is internal, with no package export, route, reaction
or production caller. Replay cannot invoke it through an event registration.

`oauthProviderTransport(configuration, network?)` copies trusted operator settings for
one exact HTTPS token endpoint, client id and redirect URI. Its returned function accepts
only private code/verifier or refresh-token material and a cancellation signal. Request input
cannot choose an endpoint or add form fields. The existing address policy checks every resolved address
and pins one to the socket. TLS verifies the configured hostname. Redirects, URL credentials,
query strings, fragments, IP literals and non-exact URL spellings are refused.
The optional network port follows the existing transport test contract; it is trusted code,
never request input. Tests map only `https://mcp.example.test/token` at `93.184.216.34`
to their disposable loopback TLS provider. Production address rules are unchanged.

The request uses a fixed authorisation-code form with a 43-character S256 verifier.
The provider checks the verifier against the challenge. Limits are 4,096 ASCII characters
for the code, 20,000 request bytes, 8,192 reply bytes and five seconds including DNS and
response completion. Cancellation destroys the request. Every error is the fixed
`OAuth exchange unavailable`, with no attached cause or provider body. No logging is added.
The adapter makes one request per invocation and has no retry loop.

A successful return is a private Buffer containing the exact response bytes, after UTF-8,
JSON and basic Bearer token-shape checks. This Buffer must never reach an API or event.
Optional identity fields are preserved privately but are not verified or trusted. This
adapter records no profile and grants no permission. The worker below stores the response.

The worker below prevents repeated sends. Confirmation, activation, reconnect, refresh
and revoke remain outside this part.

`oauth-exchange.test.ts` uses a recording local TLS provider to check the form, PKCE/client/
redirect refusals, exact private bytes, fixed configuration, TLS, address pinning, mixed
public/private DNS, rebinding, redirects, invalid and oversized responses, unfinished
replies, deadlines and cancellation. No dependencies are added. Live qualification: NOT RUN.

## One private provider send (P3-9 PR 9b; Part of #50)

`exchangePersonalOAuth` is exported for the authenticated personal sign-in process.
It has no replay reaction. It accepts trusted
session context, original start input, current settings, custody and the database lock.
Only the original frozen callback result grants one send; copies and readback grant none.
The callback event remains business authority. The worker checks the exact two-event history
and original bindings. Optional `tokenEndpoint` keeps old starts readable; exchange requires
it and the attempt digest binds it. The unchanged profile lock covers reads, send and staging.

Exact UID/version and authenticated material protect code, verifier and reply. The private
journal flushes an exclusive send marker before transport. Access/configuration/expiry checks
run after private reads, marker flush and DNS lookup, before staging and after final recovery.
History loads precede short access checks. Restart only recovers; missing results stay unknown.
The exact reply is immutable private custody. `unconfirmed` returns changeRef, sequence,
reference and optional verified identity as described above. Neither status nor custody grants identity confirmation or tool access.
Changed objects, failed flushes and lost replies are covered with real fixture services.
Valid JSON passes at 8,192 bytes and fails above it. Production guards stay unchanged.
Routes, refresh generation saving and revoke remain later work. Internal confirmation is
described above. Live qualification: NOT RUN.

## Private callback claim (P3-9 PR 8c; Part of #50)

`oauth-callback.ts` supplies `claimPersonalOAuthCallback` for authenticated server code. That code
supplies the session, configuration loader and path-loaded custody. The input names the
original consent change and profile, exact redirect URI and unflattened URLSearchParams.
All duplicate names refuse before parsing. Only state, code and issuer (`iss`) are accepted;
providers without issuer identification are not supported by this closed internal step.
Codes must contain 1–4,096 visible ASCII characters. Errors serialise as only `unknown`.
The internal start, claim, exchange and confirmation results keep their original error
in a non-enumerable `cause` property. JSON and object spreads omit it. The server uses
it to log only its fixed failure labels; provider and custody values remain private.

The callback reuses `oauth-start.ts` checks and `oauth-attempt.ts` S256 validation.
It matches the saved consent, original session/member revision, current installation,
configuration, enabled-tool scopes and original ten-minute deadline. Custody requires the
original UID/version. A separate private object stores the code before the append command.
It retains the attempt's expiry and is retained by the existing attempt cleanup rules.
The profile lock serialises staging and claim confirmation. The append watches the small
access streams and orders against admin blocks with the connection category condition.
Only one profile receives one conditional claim. No SQL record decides ownership.

Each invocation generates a fresh worker id. Exact event readback resolves a lost append
reply for that invocation only. A saved claim refuses all later invocations before custody
reads, including after restart or transport deduplication expiry. Final custody, access,
configuration and expiry checks precede a `claimed` result containing only claim/worker ids
and sequence. This result is internal and must never be exposed as public send permission.
The worker above consumes this live result once before any guarded exchange.
Replay has no registered reaction and never reads custody. Activation and selection remain
separate future commands. Normal fixture tests cover races, refusals and non-disclosure.
Live provider and fresh-install qualification: NOT RUN.

## Private OAuth preparation and consent start (P3-9 PR 8a/8b; Part of #50)

`oauth-attempt.ts` supplies internal `prepareOAuthAttempt(custody, context, configuration, rows)`.
It is not exported from the package or called by a route. The caller supplies trusted
member/session context and previously loaded server history. Preparation checks the
personal remote server, exact endpoint digest and accepted published tool rules against operator
configuration. Personal consent survives an unchanged recovery; real policy edits require new
settings. It accepts exact HTTPS issuer and consent URLs. Callback URLs also allow HTTP
on exact `127.0.0.1` with an explicit port for local browser tests. None allows credentials,
queries, fragments or URL normalisation. No provider request or DNS lookup runs here.
Required scopes come from the configured map for enabled reviewed tools, plus disclosed
protocol scopes. Blocked tools contribute nothing. Missing enabled-tool mappings refuse.
`personalOAuthConfigured` reuses the server, policy and scope checks against the current
catalogue before My tools offers sign-in. It never starts a consent attempt.

State, PKCE S256 verifier and nonce each use 32 random bytes. The existing path-loaded custody
stores them privately. The attempt digest binds the silo, member, session digest, installed
server, profile, operation, expected sequence, configuration and scopes. Attempt names
are separate from bearer generation names. The journal fixes the ten-minute expiry before
create and pins the original UID/version. Retry recovers those values; a create reply lost
before identity is pinned stays unknown. Preparation returns digests, challenge and exact
references only. It returns neither state nor verifier nor a consent URL.

`readAttempt(stage, identity)` is private recovery, requiring the exact operation, bindings,
UID and version. It never reads bearer material. Expired or changed attempts cannot be read.
Recovery checks expiry again after the final custody read, before returning private material.
Preparation also checks expiry after recovery, before reporting success.
The existing scanner and deletion adapter retain every OAuth attempt, including expired and
uncertain ones. Bearer folds and cleanup keep their existing behaviour. The journal holds
no state or verifier. No dependency or licence change is needed.

`oauth-start.ts` supplies `startPersonalOAuth` for new personal profiles only.
The [personal OAuth API](../../docs/api/personal-oauth.md) calls the existing start,
claim, exchange and confirmation functions. It recovers a saved completion before
private reads, then records the personal account choice through the existing command.
Trusted server code supplies the signed-in silo, member, session digest and member stream
revision, plus a loader for current operator configuration. Input cannot choose another owner
or add provider parameters. An admin has no override. Removal or rejoining invalidates the
old membership revision. OAuth operation ids bind silo/member/changeRef independently of the
target profile, so changing a retry's profile or server cannot create another attempt.
The attempt digest also includes the membership revision.

The existing profile lock covers preparation and the one conditional `connection.oauth_started`
append. The `connection-*` condition orders it against persistent admin blocks. The append's
`checkAccess` callback checks the original membership and server policy snapshot. The event
store binds that check to conditional publication without extending the two-second deadline.
Exact saved event confirmation precedes URL construction. After lock release and private
recovery, current membership, block, configuration, server/profile positions and expiry are
checked again. Configuration and profile/server positions are checked after the membership
wait. If the event log moved during these reads, the small checks repeat within the original
deadline. Unrelated events do not themselves refuse the link.
Only small access streams enter the two-second check; history loads happen beforehand.
Failures return fixed `unknown` without a URL. Retries retain the original changeRef and expiry
beyond transport deduplication. The private `consentUrl` contains fixed code/S256 parameters,
configured client/redirect/scopes and opaque state. No provider request or discovery runs.
The event carries references and digests only, adds no reaction and leaves bearer folds/readers
unchanged. Replay cannot read custody or return a URL. No public API is added. Guarded exchange, selection and reconnect remain later work; internal confirmation is described above.
`connection-custody.test.ts` covers real custody, NATS, PostgreSQL locks and OpenFGA, including
concurrent starts, lost replies, changed bindings and changes while dependencies are awaited.
Member removal or server withdrawal before publication leaves zero consent events. Changes
to configuration, profile or server during the final membership read return no link. Removal
and admin disable during configuration loading still refuse; unrelated activity still passes.
Live provider and fresh-install qualification: NOT RUN.
Earlier preparation-only checks are in the [receipt](../../docs/process/p3-9-pr8a/receipt.md).

## Shared private caller checks

`privateCallers` is the unchanged registry formerly in `apps/computer/src`.
The computer proxy and disabled server recall assembly use this one implementation.
The computer imports the `@opencrane/models/private-callers` entry point. Its image
copies that file and the package metadata; it does not load the main entry point
or install the library's server dependencies. The registry uses only `node:crypto`.
Registration records the conversation, turn, computer generation, input generation
and expiry. `identify` finds a live caller; `permits` checks its turn and bound thread;
`check` also matches the conversation and both generations against the registration.
Close and expiry remove permission. Used turn identities cannot register again until
restart. The two-active-caller, 4,096-used-turn and 120-second limits are unchanged.
The registry is temporary process authority, not a replacement for saved turn events.
Only trusted internal code can register a caller. Native launch wiring remains pending.

The existing computer private-proxy tests exercise the shared implementation through
the proxy. Server personal-recall tests also use the real registry, with saved turn
fixtures, to check missing or mismatched grants, ordinary turns and caller closure
during assembly. No external dependency, event, API field or runtime setting is added.

## Shared routine presence check for member reviews

`providerRoutinePresence` is exported for member departure reads. Its internal result
includes the captured generation and a `checkCurrent(deadline)` function. That function
rechecks checkpoint coverage, generation and category position without fetching another
routine row. Member review hashes include the generation and position. Provider replies
still contain only the existing status and position fields. No event or API field is added.

## Custom tool continuations

`model-request.ts` accepts an optional `namespace` of at most 200 characters on
`custom_tool_call`, matching the existing function-call rule. Codex includes it
when returning the result of `functions.exec` to the model. Unknown fields,
non-text outputs and hosted tools remain refused. Tool dispatch still uses the
normal permission and saved-policy checks.

`test/model-request.test.ts` checks the exact accepted field and strict refusals.
`scripts/stage-b-read.test.mjs` checks a real Codex read and its next model request
through the gateway. See the [offline read diagnosis](../../docs/process/stage-b-read-failure/receipt.md).

## Takeover approval cancellation

`readApproval` reuses `readComputerControl`. Only a verified control with the exact
assistant and affected turn can cancel. Computer identity before the approval request
supplies its computer id and generation, including older resume records without a new
generation. A newer replacement cannot cancel consent from a different generation.
The existing conditional append and readback save one `approval.cancelled` with
`cancelReason: takeover`. Concurrent readers and a racing decision reload the saved
result. Used consent retains dispatch evidence and cannot retry during matching control.
History loads do not add conversation or computer streams to access watches.

## Conversation records for gateway decisions

The models process supplies `decisionConversationReader` to `startDecision`.
The reader uses the conversation projection's event index to load creation,
participation and closing records, the current turn's records and queued message,
and the latest message and turn start. It excludes the shared list of output reports.
The reader converts the remaining event-store clock budget to the PostgreSQL clock.
All lookup queries share that database deadline; event reads keep their original deadline.
It first proves that the index contains every global event position from one through
the lower of its checkpoint and the captured event position, without gaps. It also
compares the conversation's row count and latest position with an independent
coverage record saved in the same projection transaction. A missing row or missing
coverage record refuses the decision. It also checks every returned reference against
the saved NATS event. These records retain
requester, payer, turn, approval and shared-child checks without replaying earlier messages.
The reader then reads conversation activity after the projection's saved global
position, through the request's captured position, only when that range spans at most
64 global positions. A larger gap uses an already caught-up event-store summary.
Without one it refuses with `Conversation history is catching up` and starts a separate
background catch-up, bounded to ten seconds on the event store’s selected clock.
The refused request consumes no approval and dispatches no call. Later confirmations retain the same access deadline and read only activity after that captured position.
Sparse snapshots keep their checked position even when they omit output reports,
so approval confirmation cannot replay those reports inside the short write check.

Approval cards, held-call status and commands use this reader too. `readFirstEvent` shares the saved
creation position with participation and private-session checks. A lost or changed
creation still refuses the operation; no private content or access result is cached.
The bounded-reader test records both single-event and stream reads at 100, 1,500 and
5,000 earlier messages. Restoring the whole-history path must fail its read-count limit.

## Tool history and the shared request deadline

Ordinary MCP decisions keep the original two-second deadline from request start.
They read the indexed conversation records before taking the access snapshot, then
check only later activity and the small access streams. They do not restart the clock
after history. The gateway keeps its original two-second authorisation timeout.
Managed-model and Memory preparation keep their separate deadlines. Their gateway
transport allows fifteen seconds for the existing ten-second history preparation
and the later two-second access check. This transport wait does not extend access
or the lifetime of a signed Memory pass. Legacy model calls keep their earlier wait.

`test/decision-fence.test.ts` keeps its refusal and money assertions unchanged.
It checks history plus access exceeding two seconds, and a late decision after the
gateway has timed out. The latter must record a refusal and leave no reservation or
uncertain hold. `apps/server/test/integration-access-gateway.test.ts` also advances
the monotonic clock by 2,100 ms after history, or by 1,900 ms after history and
200 ms during access. Both must return 503 with no remote call. Its ordinary call
still requires 200, one remote call and the same request bytes. All cases require
the bounded history read to finish before access reads.

## Gateway configuration checks and call usage

`gatewayUsage` ignores the exact `default/configuration` route for every HTTP status.
The route only confirms which configuration the running gateway serves. It sends no
model or tool request. Previously, its successful probes became random
`gateway.observation_recorded` events with `observation_missing`. Those writes could
change the global event position during a conditional budget append and stop the writer.
Ordinary model, tool and provider refusal observations keep their existing behaviour.
The `default/personal-model` route has no company reservation. Only its HTTP 401
authentication failures enter the gateway audit. Models records personal dispatches.
`test/gateway-start.test.ts` checks 200, 401 and 403 control responses, alongside the
existing provider JWT refusal test.

## Private gateway refusal diagnostics

The decision service logs `Gateway request refused` at warn level before recording a
caught refusal. Each line contains its generated `requestId`, route, check stage,
elapsed milliseconds and a fixed reason label. The request id joins the private log
to `decision.recorded`. Unverified turn ids are never copied from request headers.
Only explicitly listed exception messages and known error classes select a label.
Unknown errors use `decision_unavailable`; raw errors, stacks, headers, credentials
and request bodies are never included. The public response and event contract stay
unchanged. Operators find these lines in the models process log, beside the gateway.

`test/decision-refusal.test.ts` resumes a computer, restarts the decision service and
calls the real gateway with current and stale credentials. It also checks malformed
credentials and an unavailable event read with a secret canary in its exception.
The authorised resumed call succeeds offline. The live rerun's 403 has not been
reproduced; its cause remains unresolved until a live run captures the diagnostic.

## Local demo TLS fixture

`@opencrane/models/testing/remote-mcp` accepts an optional HTTP request handler after
its existing wrong-hostname flag. A supplied handler replaces only the synthetic RPC
responder; DNS, certificate creation, TLS listener, pin mapping and cleanup stay shared.
Existing callers keep the default responder. With a handler, `calls` and `received`
are not populated; connection and pin counts remain available.
`infra/dev-stack/test/demo-remote.ts` uses this to serve the real demo routes and checks
one permitted hostname and the production TLS options before allowing the local mapping.
This is test-only support and is not imported by either production entry point.

## Decision cost fixture scheduling

`test/decision-cost.test.ts` pauses the first cold grant read until admission
returns 403. It checks one saved Deny and no reservations. After releasing the
read, it waits directly for `readDecisionGrants` with the existing two-minute
history budget. It waits for the latest requester and assistant grant receipts
through `auth.applied(eventId)` before warm-up. A regression withholds a new requester
grant receipt while model permission already exists, then applies it through the
real handler. Preparation must wait for that receipt.

`prepareDecisionWarmUp` also reads `ownership-test`, `member-alice` and
`assistant-assistant` with the same preparation deadline. These first small reads
would otherwise run inside the HTTP warm-up. A regression confirms both model
permissions are allowed, then delays only the first assistant lookup by 2,200 ms.
Preparation must finish that read before starting the HTTP call. The HTTP call
still reads current access again under its normal two-second deadline.

The fixture's token issuer has a frozen clock for credential tests. After a long
seed or history read, `issue()` can therefore issue an expired two-minute turn token.
These volume tests sign a fresh token from the real clock before each request,
keeping the normal two-minute lifetime and the same turn claims. A regression moves
the fixture clock back 121 seconds: its token must receive 403 without holding money,
and a fresh token must receive 200. One successful warm-up precedes the measured
admission. There is no admission retry loop. Successful calls must still take less
than two seconds, read no old grant rows and keep their reservations unsettled. Background dispatch
stops before the volume seed. Production defaults are unchanged.
[Own checks and the other 503 causes](../../docs/process/evidence/ci-flakes-3.md).

## Saved-thread native consent capture

`test/codex-native-capture.test.ts` runs only with `CODEX_CAPTURE_IMAGE` set to the
existing computer image. It starts normal disposable NATS, PostgreSQL and OpenFGA
fixtures and the pinned gateway. A Unix socket carries the container's MCP calls
to that gateway while the container uses `--network none`. Model replies stay local.
The fixture grants no production consent. It uses the existing requester decision
command to reject each Ask and checks that the upstream received no tool calls.
Both successful and failed capture output go to `capture.json` with mode 0600
inside the run's private temporary directory. The existing cleanup removes that
directory. No capture output is kept outside it. Ordinary tests check both output
paths, the permissions and removal without needing the capture image.
See [the commands and results](../../docs/process/p3-5-pr12capture/receipt.md).

## Test dependencies

The conversation activity, direct-mode, participation and delegation replay tests live
here because they use models. They use `@opencrane/projections/testing` for disposable
PostgreSQL databases. Set `PG_TEST_URL` before running them.

## Egress socket checks

P3-20 #61 PR 2b is split again to keep this change near 600 lines.
`src/egress-guard.ts` provides `connectEgressDestination` for the relay registry.
It validates host/port with `egressDestinationSchema`, reads a TLS ClientHello,
resolves every address, checks all answers, then connects to the first checked IP.
The caller receives the paused incoming socket's buffered bytes and the connected
upstream socket. It must forward those bytes and own both sockets afterwards.
There is no fallback or connection pool. Each call resolves again.

Each read, DNS lookup and connection attempt has a one-second deadline. A ClientHello
must fit in one TLS record and at most 16 KiB of buffered input. TCP fragmentation
is supported; a ClientHello split across TLS records is conservatively refused.
Exactly one visible SNI name must equal the approved, normalised hostname. Missing
or repeated names, duplicate extensions, malformed lengths and ECH are refused.
Errors use fixed reasons and never include bytes, DNS replies or underlying messages.
The production defaults use `lookup({ all: true })` and `net.connect` with a checked IP.
Tests inject both functions and map that IP to a recording loopback upstream.

The shared `address-policy.ts` moved unchanged from server integrations. Both remote
MCP discovery and this guard now use it through the models package.
The existing gateway assertions remain. Additional cases use these socket checks
behind real gateway/NATS fixtures and check exact bytes without outer credentials.

`src/egress-relay.ts` owns one loopback listener and both sockets per permit.
Registration validates the destination and accepts expiry only within the next 60 seconds.
Each permit is accepted once per registry lifetime, including after expiry. Used permit
ids remain in memory until the registry is discarded; expired listeners and sockets do not.
A used or closed listener stays bound until expiry and refuses additional connections.
Closing by permit, exact normalised host/port or all cancels pending work and open tunnels.
The injected callback receives one close record even if it throws. It runs synchronously
and must not block. Counts are bytes written to each socket, including the initial hello;
they do not prove that the remote application received or processed those bytes.
`connectedAt` is the time the checked upstream connected, or null if it never did.
`address` is the checked IP passed to the connector, or null before that step.
Reasons are finished (socket ended), failed (transport error), refused (guard refusal),
expired, revoked (explicit closure) or unavailable (explicit outage closure). The first close determines the record.
The gateway fixture registers one relay after each allowed guarded CONNECT decision.
Production admission tests also run the startup receipt wiring. Routing-only tests
keep their relay checks without adding receipt file and event writes.
Own checks are in [the relay receipt](../../docs/process/p3-20-pr2c-relays.md).

NOT BUILT: checked-set fallback. Startup wiring is described below.
Capabilities, admission rules and outage watchdogs are described below.
Durable closure receipts are described below.
Production startup enables CONNECT for supervised web requests. Fresh-install evidence
is recorded with the feature’s journey.
Own checks are recorded in [the receipt](../../docs/process/p3-20-pr2b-guard.md).

## Durable relay closure receipts (P3-20 PR 2d; Part of #61)

`createEgressReceipt` is private to this package. Create it before registering a relay,
with its trusted silo, request, permit, channel and exact destination. Its stable id
hashes JSON `[silo, permitId, "tunnel-close"]`; the stream is `egress-<requestId>`. Pass `capture` to the existing close
callback. The callback copies validated fields into one pending record and starts
one asynchronous save; both sockets have already been destroyed. It rejects changed
records. The private caller owns the directory and one receipt object per relay.

The writer retains one JSONL file of at most 4 KiB with mode 0600. It syncs a temporary
file, links it without replacing existing evidence, then syncs the directory before
appending. Disk failures retain the record in memory. Store failures retain it on disk.
`retry` joins an in-flight save, otherwise attempts one append with a one-second
store deadline. Each read also has a one-second deadline. No retry timer is installed.
The saved event must match the original before status advances to saved. The evidence
file stays available for explicit restart recovery; this function scans no directory.
It returns pending on unavailable storage and never repeats network work.

`egress.observed` stores the callback fields and destination digest. Finished, expired,
revoked and unavailable closures have unknown outcome; failed and refused have error.
No closure proves successful processing. Invalid or foreign files are refused before
append. The event parser requires the silo-derived id, stream and system/models source.
This is application validation; separate process NATS credentials remain #432.

Tests use the pinned gateway, recording upstream, real NATS and PostgreSQL audit replay.
Native enablement remains a later part. Outage detection, admission,
capability binding, revocation checks and restart scanning are described below. The authorised original-receipt API
is deferred to keep this part below about 600 changed lines. The existing audit table
rebuilds receipt ids and outcomes; richer safe connection detail reads are still deferred.
Production CONNECT is enabled for supervised web requests. General command-worker
networking stays off. The personal Memory web journey is recorded below;
wider native qualification remains NOT RUN.

## Native egress route qualification

P3-20 #61 PR 2 is split at the gateway prerequisite to stay below 600 changed lines.
Production `models-main.ts` supplies `startGateway.egressDecisionUrl` using its private
decision listener, enabling CONNECT and `/egress/capability`. The opt-in control URL accepts only HTTP
on `127.0.0.1` with an explicit port and no credentials, path, query or fragment.
Only the `computer-egress` JWT audience can reach this route. Model, MCP and provider
routes retain their separate audiences. Personal Memory-on turns use the same domain
list, current-access checks and saved egress Activity as ordinary personal turns.
The saved assistant kind must be personal. Shared, team Memory and routine turns
keep their existing refusals.

HTTP extAuthz copies the incoming method in agentgateway v1.5.0. The control call
overrides `:method` to POST and passes the CONNECT authority and verified bearer.
The dynamic backend reads only `extauthz.relay`. A route rule requires a numeric
loopback relay address. Missing metadata has no caller-host fallback. Request
headers are replaced before relay forwarding. No retries are configured.

`BudgetActor.admitDispatch` now accepts the non-metered `computer-egress` call kind
without a money hold. It uses the existing queue, saved stops, current-access
callback and single-use dispatch event. Paid model calls still require a matching
open hold. The fixture saves a decision first and consumes this gate before replying
to extAuthz. The production admission handler is described below.

`test/egress-gateway.test.ts` uses real disposable NATS and the checksum-verified
gateway with a recording loopback relay. The control service is a test fixture.
It also verifies tokens strictly; the gateway JWT check alone permits clock skew.
The fixture is not a production capability issuer or policy reader. Its optional
relay registry tests the socket checks and closure described above.

Remaining PR 2 work: authorised receipt reads and open receipts. Durable close/outage receipts
are described above. The binary removes raw Host before extAuthz;
authority/Host disagreement still needs proof or the accepted broker fallback.
The first routing-only receipt did not cover DNS or TLS checks. Open-tunnel expiry
is now tested through the real gateway. The computer bridge uses this route for
supervised shell web requests. The [personal Memory web journey](../../docs/process/work-brief-1221-s3/journey.md)
passed on one fresh package at both browser widths. Wider native qualification
remains NOT RUN.
The [receipt](../../docs/process/p3-20-pr2-gateway.md) records this limited proof.

## Dated MCP catalogue evidence

Tool lists carry check and expiry dates; undated lists cannot authorise calls.
`tool.approval_requested.policySequence` stores the stable `policyRevision`,
not the latest MCP stream position. Unchanged checks keep waiting approvals valid.
Failed checks advance that revision, so a later successful check cannot revive an
unread pending approval. Saved drift stays held through discovery, review and legacy
publication. `test/mcp-dispatch.test.ts` checks zero fixture calls after gateway restart;
this is not a watch-worker restart test. The remaining work is listed in the
[durable hold contract](../projections/README.robot.md#durable-drift-holds-48-pr-3-first-part).
The [projection contract](../../libs/projections/README.robot.md#dated-mcp-catalogue-evidence)
records snapshot and expiry rules for #48 PR 1.

The shared policy reader checks complete saved definitions and hashes before keeping
review choices or renewing catalogue evidence. It binds every event to its exact MCP
server and silo. `test/codex-mcp.test.ts` seeds bad saved records to check gateway refusal
and unused waiting approvals. Model test fixtures now use complete checked definitions;
access deadlines, volume limits and gateway assertions remain unchanged.

MCP decisions use one saved history for both tool rules and review details. They do not
read the same history again for review text. Memory discovery keeps recall available
when remember is blocked, including with slow catalogue reads. The two-second deadline,
current grants and permissions, catalogue hashes and expiry checks still apply.

Memory discovery checks recall once and uses the same checked catalogue to decide
whether to list remember. `toolDecision` supplies the existing review, mode and zero-cost
rules for both. The backend repeats its own access check; write confirmations still
read current policy. The slow-read regression keeps the original two-second lifetime.

## Shared child model calls

The turn pass may carry `sharingClass: shared_only` only when the server saved that
class on the matching `computer.turn_started`. The pass keeps this separate from
`executionMode`. Model calls use the sender and the child assistant's recorded payer.
MCP and memory routes apply one refusal check after verifying the current turn and
before preparing personal credentials or Memory history. The check uses
`sessionConfiguration` derived from the checked signed class. It also refuses
preparation passes, as well as final Memory passes and MCP permits.
`decision-context.ts` checks the shared assistant payer using the configuration
from saved assistant and conversation facts. It also requires the saved start payer
to match. It reuses the bounded authority reader for assistant facts.
The gateway keeps its creator check and subchat exemption. Memory admission derives
the execution configuration from the saved mode and refuses missing or invalid modes.
A private turn cannot claim the class, and a shared child cannot omit it.

## Internal descendant admission

`admitDescendant` saves `computer.turn_started` and then a version 1
`delegation.started` for a signed internal decision. Each stage makes its own conditional
append to one stream. It returns `{ admission, start }`, both original stored events.
No route or production signer calls it. Native calls remain disabled. Admission requires
a matching saved root allowance and paying group; it cannot create or resize one.
The native bridge, thread grants and Stop work remain in later design rows.

The decision uses ES256, the configured issuer, audience `delegation-admission`,
`typ: descendant-admission`, the silo, and the full native start binding. It expires
within 120 seconds. Its `jti` and delegation id are the SHA-256 of the JSON array
`[silo, rootId, computerId, generation, spawnItemId, threadId]`.
No signature, another audience or a changed signed payload refuses admission.

Admission accepts private agent sessions with an explicit `memory_free` root, or
`shared_child` sessions with a `shared_only`, `restricted` root. Both require a saved
model/provider choice. Shared children copy `sharingClass` into both admission records
and keep `dataClass: shared`; private children keep `dataClass: private` at every level.
Shared admission checks the chat and assistant payer and current group membership.
It reads child and parent participation before the two-second authority check, then
reads only later changes. Inherited joins must still match the original parent joins
for the requester and chat creator. Rejoining the parent does not restore inherited
access; an explicit child join can grant a new period. No authority watch is added.
`test/shared-descendant-admission.test.ts` covers both levels, copied fields, narrowed
scopes, stale OpenFGA allows, closure, Stop, payer mismatch and two competing replicas.
Descendants keep the requester, payer, generation, conversation, model and provider.
Their model scopes narrow the recorded parent maximum; every other scope stays empty.
Current permissions and applied grant receipts are checked again, including inherited
revocations while OpenFGA still returns an earlier allow answer.

The computer stream enforces two descendant levels, four lifetime children per parent,
eight lifetime descendants per root and four active descendants. Closes free only
active slots. A conditional append serialises competing replicas. Conflicts reload
and repeat validation, within ten attempts and the original ten-second deadline.
Retries compare the whole binding and return the original event. Changed retries refuse.
After every successful append result, admission reads that exact stored position and
checks the event identity and full binding. Duplicate recovery cannot return a caller's
proposed event when another replica saved different scopes under the same id.

The start is copied from the saved computer admission, with that event's exact id and
position in `computerAdmission`. Its event and command id are
`delegation-start:<delegationId>`, on `delegation-<delegationId>` with expected position 0.
Retries read saved records before appending and work beyond the NATS duplicate window.
A competing append must match the original record. Missing or unavailable status never
allows an unchecked append or grants permission. Legacy starts and changed fields conflict.

`readDescendantAgreement(store, silo, assistantId, delegationId, deadline?)` reads the computer
history and the original delegation start within ten seconds. It returns the same pair
only if their full delegation binding and admission reference agree and the computer
admission is open and the delegation has no later record. The optional deadline replaces
the ten-second default. It performs no append or effect. Read errors contain no binding values.
The future minting caller must also check current root, access and spending rules.

History and grant summaries load before the two-second access check. That check watches
only the existing small authority streams. Later root activity is read incrementally.
`test/descendant-admission.test.ts` uses real NATS, PostgreSQL, OpenFGA and gateway
fixtures. The duplicate-window test uses the already installed Apache-2.0 NATS client
(`@nats-io/jetstream` 3.4.0), declared as a test dependency.
`test/delegation.test.ts` retains the refusal of native credentials and calls.
The tests cover lost replies at either append, retries after NATS duplicate expiry,
competing starts, changed bindings and references, missing/legacy/closed records,
unavailable reads and projection replay. These records grant no call authority and
create no budget event, hold, token or upstream call. Live native qualification: NOT RUN.

## Native child spending checks (P4-11 PR 2f; Part of #93)

`requireDescendantAllowance` reuses the budget event summary. Admission and native
calls must match the saved root id, root turn/thread, requester, conversation,
assistant, computer generation and paying group. A saved root stop refuses them.
Spending history loads before the short access check; later confirmations read
only new events. No conversation stream is added to the authority check.

`reserveNativeCall` is an internal operation with no HTTP route or production caller.
Its inputs are already verified computer/turn claims and the raw request body.
It repeats the access checks used by the HTTP refusal path. The actor verifies
the original turn and thread alongside the child identity. The same reported
charge counts once against the shared run allowance and each applicable scope.
The child receives no separate allowance.

Tests use one budget writer, NATS, PostgreSQL and OpenFGA. They cover concurrent
calls, late and duplicate usage, blocked retries, separate roots and replay.

Scope is PARTIAL: this is the saved allowance and internal capacity part of row 2.
Token minting, authenticated bridge evidence and execution remain deferred.
Internal request-cost, recovery and root dispatch checks are described below.
Both multi_agent settings and native credential issuance remain off.
Fresh-install qualification: NOT RUN.

## Budget writes

Native calls pass through `native-call-check.ts` before conversation activity for an
ordinary turn, request body reads, policy, approval, budget checks, holds or dispatch.
Private and shared native chains have the requester followed by one or two saved delegation ids.
Every signed turn claim and the authenticated computer identity must match the saved
admission. The selected model must also belong to its recorded scope. Both records
and parent records load within the decision's original two-second deadline, before
any authority check. The shared admission helpers check root and parent bindings.
Root Stop, completion, closure and computer changes refuse; unrelated activity does not.
A matching call ends with `NativeDelegationDisabled`; `decisionError` exposes
its fixed message. Access errors contain no ids. No new watched stream is added.

`descendantAccess` in `descendant-admission.ts` supplies the same access checks to
admission and native calls. It checks current requester and assistant permissions on
the saved model, applied grant receipts, shared participation and the saved payer's
team membership. The call supplies the original decision start and deadline to every
store read and the two-second authority check. Histories load before that check;
confirmation reads only later activity. No additional stream is watched.
Shared calls require the saved shared-only class. Parent leave/rejoin cannot restore
an inherited child join; a new explicit child join can. The personal-assistant test
uses a team payer saved only on the turn records, so another team cannot substitute.
`test/native-call-access.test.ts` proves both depths reach the disabled refusal on the
model, MCP and memory routes, then refuse stale revocations and lost participation or
payer membership. Invalid JSON and observed reads prove these checks precede body,
policy and approval handling. Budget positions, holds and dispatches stay unchanged.
Native admission and calls now require the saved allowance described above.
Minting, bridge work and Stop execution remain separate.
`test/native-call-check.test.ts` uses admissions made by `admitDescendant`, real fixtures,
individual changed claims, unavailable reads and exact final refusals on model, MCP
and memory decision routes. Native credentials remain disabled. Live qualification: NOT RUN.
The delegation records themselves grant no spending authority.
`test/delegation.test.ts` checks legacy and native refusals through the real gateway,
with zero upstream calls and zero reservations.

BudgetActor replays every budget event before writing. Its appends opt into the
event store's `historyChecked` mode, using the last applied sequence. Ordinary
commands use fresh UUIDs. Configure checks its caller's command id against the
history before appending. A lost reply is found after the original position;
another writer's event causes a conflict and disables the old actor.
`test/actor.test.ts` checks reservation reads on 500 events, configure repeats
and the old actor stopping without holding money.

## Recovery after store outages

Model sends and provider checks use `BudgetActor.admitDispatch`. It saves one
`budget.call_dispatch_admitted` after checking stops, reported usage, the call binding
and current access. Admission does not charge the call.
The [event contract](../../docs/architecture/events.md#budgets-single-writer-actor-per-silo) lists its fields.
Reachability checks need no hold. Managed model calls remain disabled.
Tool and memory sends use this same gate, with `model: mcp-zero-cost` and no hold.

A retry of a provider check never sends it again. It returns the original receipt
without writing while the first check may still be running. Recovery can finish
an attempt only after its reservation is older than the 15-second gateway timeout
plus a five-second margin. Without a reservation, the original request must be
older than that same limit. Where a saved spending refusal matches the
undispatched attempt, verification reports `budget_refused`. A gateway error
alone does not prove a refusal. Missing evidence stays open for review.
The successful append permits one gateway send; duplicates return no permission.
The pinned routes have no send retry policy. A lost append reply stops the actor
until its state can be recovered. New calls carry `dispatchGate: 1`.
The actor closes a call at zero only with proof it was never sent or that it
was rejected without usage. Otherwise it saves `budget.reservation_expired`
before recording uncertainty. The same ID cannot be sent again, even after
restart with an earlier clock. Late reports still settle the original call.

When an allowed call reports an unknown result after a zero-cent release,
`uncertain()` saves `budget.settled` with `settledCents: 0` and `outcome: unknown`.
This reopens review at zero until a receipt arrives. Repeated reports are
idempotent. Without an allow decision, a report raises `effect_without_permit`.

`test/dispatch.test.ts` uses real NATS and the pinned gateway with a recording
upstream. It checks both sides of the stop boundary, lost replies, duplicate ids,
replay and both expiry orderings. Legacy expiry tests assert zero upstream
requests and refusal after replay with an earlier clock. Separate tests cover
unknown holds, each duplicate key, capacity without a saved stop and revoked access
before recording exhaustion. `test/hold-leadership.test.ts` checks stale writers
and admission queued behind expiry. `test/actor.test.ts` keeps legacy holds and
later evidence conservative. `test/hold-recovery.test.ts` covers store outages;
`apps/server/test/providers.test.ts` checks the provider path and expiry before
admission. These tests send no paid model request.

Phase 2 #29 and Phase 3 #54. The decision process verifies the lifecycle computer and
thread-bound turn tokens; agentgateway v1.5.0 enforces its answer and sends
Responses requests to OpenAI. Reuses S0.2's ext_authz/header allowlist and
S0.1c's native streamed usage fields and checksum-verified binary fetcher.
Before switch-on, startup uses `backendAuth.key.file` to read `.keys/.openai-key` inside
agentgateway, never the server or computer.

### Managed gateway proof, part of #104

`startGateway({ managedCalls: true, ... })` makes `/v1/responses` ask
`/authorize/models/managed`. The shared `gatewayConfig` builder supplies this
route; the default remains `/authorize` with the deployment key file.
The optional route omits `backendAuth`. It takes `x-provider-key` only from the
decision reply into private extAuthz metadata and builds upstream `authorization`
from that value. It also takes `x-reservation-id` for native usage reporting.
Caller headers cannot supply that metadata. The key is not copied into client
responses or the usage file. The route needs no static key file.

`test/managed-gateway.test.ts` uses the pinned v1.5.0 AI backend, a recording
upstream and a scripted decision reply. Its fixture starts real NATS, PostgreSQL
and OpenFGA. It checks two different keys, token counts, caller header isolation,
provider errors, decision refusals and absence of key values from gateway logs,
events and responses. This is a gateway test, not proof of managed admission.

PR 5b adds `/authorize/models/managed`. It requires switch-on and signed claims
matching the recorded turn. `decision-provider` keeps at most 64 exact-provider
summaries, each holding only the latest configuration and verification facts.
It checks the same-silo OpenAI connection, saved-key command and enabled model,
recomputes the custody reference and reads the key before the disconnect guard.
Managed history reads have their own ten-second limit. After history is loaded,
access checks start a fresh two-second limit, shared by custody reads and rechecks.
Only the small access streams are watched. Activity rechecks start at the position
captured before history, so changes during loading still refuse the call.
Model removal refuses; verification, rotation and binding changes do not.
A disconnected client is refused before money is held.

The actor validates the reservation before either switch-on guard. Only complete
managed calls with a request id, generation, dispatch gate and access callback
can reserve after switch-on. A switch-on conflict repeats that callback; another
budget writer still stops this actor. Refusal before send permission releases at
zero. Later usage keeps the saved payer and tariff, with once-only settlement.

Own checks and remaining qualification are recorded in the PR. Tests cover real
switch-on, restart without custody reads or new holds, model-selection races,
cold and warmed 5,000-event provider histories, shared custody and concurrent credentials.
The cold-history test calls the decision HTTP endpoint and delivers 5,000 saved
events to an empty decision summary after a controlled delay beyond two seconds. It also checks the fixed refusal and zero money held after the history
limit, and refusal when access changes after history. The gateway still stops waiting
after two seconds; these tests do not claim a cold call through that gateway succeeds.
The models process now selects this mode from recorded switch-on and refuses a
leftover fallback file setting. `startGateway` needs no key file in managed mode;
legacy configuration requires one. `GatewayRenderSettings.managedCalls` preserves
the mode through worker reloads. Dev-stack custody wiring remains for PR 5d.
No stack or paid provider call proves this route yet.

- `BudgetActor` loads the NATS budget stream and serialises reserve/settle
  commands. Each command does one conditional append. The process entrypoint
  uses the existing PostgreSQL session lease adapter to elect one actor;
  an append on acquisition excludes the previous writer. Unknown append outcomes
  block money decisions until recovery resolves them. SQL holds no budget rules or authoritative state.
- Defaults are **2,000 cents/day and 20,000 cents/month**, UTC.
  Each confirmed charge belongs to its call date. Unreported calls cost
  nothing against either limit while their status is unresolved.
- Owner decision, 2 October 2026: allow all eleven requested models and keep
  optimising; choosing the right tool matters more than cost. The registry in
  `src/state.ts` is the only price data: Astra, 6.1 Sol, 6 Luna, 6 Sol,
  5.6 Sol/Terra/Luna, 5.5/5.5 Pro and 5.4/5.4 Pro. `gpt-5-nano` and
  `gpt-5-mini` are retired and refused for new calls. Their original price rows
  remain available to settle pending reservations at the recorded tariff.
  Standard rates are pinned from
  [OpenAI pricing](https://developers.openai.com/api/docs/pricing), checked
  2 October 2026, at the existing planning FX of EUR 95/100 USD. Prices are
  integer euro cents per billion tokens, preserving fractional USD-cent rates.
  BigInt arithmetic retains fractional costs across calls.
  Short context is **at most 272,000 input tokens**; above that, the whole
  request uses long-context input, cache and output rates. Settlement uses
  total input to choose the tier, then charges reported cached input and cache
  writes at their separate rates. Unsupported cache usage fails closed.
  This is a planning tariff, not invoice reconciliation or live FX conversion.
- `src/routing.ts` holds the task table and one selection function, following
  [OpenAI model guidance](https://developers.openai.com/api/docs/guides/model-selection).
  Chat turns use **gpt-6.1-sol**. Ambiguous problems, deep analysis and ambitious
  deliverables use **gpt-6-astra**. Scoped tasks, triage, frequent automations,
  conversation titles, upload classification and summaries use **gpt-6-luna**.
  The bridge accepts an explicit task kind (default `chat_turn`) and selects
  the model on every turn, including resumed threads. It never guesses task
  difficulty from message text. Refine the rows using measured success, latency
  and spend; there is no learned router. Automation execution is still future work.
- `BudgetActor.beginCall` checks previously settled spending and creates a
  one-use call ID. `budget.reserved` carries zero cents. Its original identity
  binds usage to the payer, model, tariff, turn and optional root. Check again
  before dispatch. Concurrent calls can finish above the limit. The next paid
  attempt is refused when usage reaches the limit.
  `settlement-amount.ts` reconciles receipts for the same ID and keeps the
  largest verified charge once. Each saved observation must match the permit,
  computer, model and tariff. Its cost must agree with the reported tokens.
  An invalid observation leaves the outcome under review without setting the
  charge or blocking a valid receipt or human resolution.
  For a positive model charge, `budget.settled`
  carries the token counts and price table ID from the matching receipt. Replay
  checks the price table against the reservation and the rounded amount against
  `settledCents`. Earlier records and manual settlements without counts keep their
  whole-cent value. Compare exact totals with the limits and round once for display.
  Only inline text and local function/custom calls are accepted. Media, hosted tools,
  stored history, background requests, multiple completions and premium tiers
  fail closed. The caller supplies `stream: true` and `max_output_tokens` from
  16 (the [API minimum](https://developers.openai.com/api/reference/java/resources/beta/subresources/responses/methods/create))
  to 2,000. Codex function/custom call history, string or text-block custom results, tool-result IDs, reasoning
  continuations and assistant message phases are preserved; unknown fields remain refused. The gateway fixes the
  service tier to standard pricing.
- IAM uses current requester ∩ assistant resource grants in live OpenFGA.
  The claimed computer generation, ready state, conversation and active turn
  are read from events on every call. JWTs are ES256, with strict expiry;
  turn claims include `thread` matching the actual Codex `session-id`, signed `conversation`, `requester`, `task` and allowed `model` and the current
  `computerTokenId`, with at most 120 seconds between `iat` and `exp`.
  The server chooses the allowed model from the task-routing table; admission
  refuses a different request model before reserving or reaching the provider.
  Both use `libs/auth` and the configured `TOKEN_ISSUER`; the gateway verifies
  the same public keys. Computer tokens include the claim generation, and
  only a matching Ready event permits model admission. Ordinary turns carry only the
  requester in their delegation chain. Native calls can carry two descendant ids,
  but still refuse after the saved-record checks described above.
- Only reservation ids, token counts and a fixed error outcome survive the gateway log filter.
  Observations are appended as `effect.observed`; the existing handler runtime
  delivers `settle-budget` to the decision process. Its settlement endpoint
  accepts an event reference and rereads the recorded effect, never a supplied
  amount. A duplicate effect cannot charge twice. Observed provider rejections
  without usage settle at zero cents. Timeouts, lost connections and other
  missing outcomes produce `effect.uncertain` after three minutes. An
  unknown tariff leaves the outcome open for review. Other usage reports
  can still be processed. A paid refusal records `budget.exhausted`.
  All decisions use `decision.recorded` with a digest of the
  verified context when available; gateway JWT failures occur before ext_authz.
  The loopback `/maintenance/prepare` endpoint accepts a saved scope and night
  identifier. It returns only whether metadata preparation is available and
  grants no send permission. An eligible personal scope can allocate one root
  through this process's existing budget actor. The actor checks the 100-cent
  allowance and current global, group and assistant capacity in its serial queue.
  The saved scope result points to that root. Lost replies recover the same root;
  no preparation response permits a model or tool call.
- `budgets` is a PostgreSQL projection using the existing runner. The worker
  upgrades older projections to version 7 by replaying budget, call and effect rows before resuming.
  Rebuild online with `npm run replay -- budgets --verify`; a repair changes
  the generation and preserves the live table's reader grants.
  `GET /api/org/models` uses live owner/admin authorisation and returns models, prices, the task-routing table and context threshold,
  daily and monthly settled totals, zero reserved cents and both ceilings.
  Its `budget` field includes each configured group/assistant ceiling and totals.
  `readBudget(db, silo, store)` loads the saved budget state, then applies budget events
  after its saved position with the shared `applyBudget` function. It reads the new
  events within ten seconds and changes no stored state. A failed event read fails
  the request; it never returns the older amounts as current. The organisation
  totals endpoint supplies the event store so a stopped projection worker cannot
  freeze the card while the call list shows newer records. Callers that omit the
  store still receive the saved projection alone.

The budget summary still stores reservation history in one JSON projection row.
Call pages use separate indexed rows. Summary compaction remains later work; the
event stream remains the source of truth. Owners and admins can record evidence to
resolve an uncertain effect. Price administration remains future work.
A pending call can settle after expiry without being sent again.

## Monthly budgets (P3-13)

`memberBudgetSummary` calculates the Account card from existing `BudgetState`.
It selects the requester’s reservations in the current UTC month before using
`totals` for the overall and per-model amounts. The same usage rules apply to
member and admin views. Late charges belong to the original call month.
An assigned personal assistant inherits the installation’s monthly limit through
its default paying group. A configured assistant or paying-group ceiling can
reduce it. A person with neither an assistant nor an assigned group ceiling gets
null, not zero. Remaining
cents are the assigned limit less this requester’s reported use, clamped at
zero. The reset date is the first of the next UTC month. This read adds no event,
projection, permission, spending policy or dependency.

`BudgetActor.start(2000, 20000, 'personal-default')` seeds the installation's
explicit default paying group on a fresh stream. Existing streams keep their
recorded configuration; an Owner/Admin must configure a missing default before
new personal work can start. The server binds personal work at turn admission;
shared work must name its group in `conversation.created.payingGroupId`.
Decisions only use `computer.turn_started.payingGroupId`. Retries and descendant
calls retain it; changing the default affects newly admitted work only.

`configure` queues one `budget.ceiling_set` behind the same fence as reservations
and settlement. Each paid send checks global daily and monthly limits plus
any group and assistant monthly limits. The timer records the UTC month
boundary. Reads and admissions use the original UTC call timestamp.

Owner/Admin reads and writes `/api/org/models`; POST accepts `commandId`,
`expectedSequence`, `scope` and `ceilingCents`, plus `scopeId` for a group or
assistant. Global writes may set `dailyCeilingCents` and `defaultPayingGroupId`.
Amounts are non-negative safe integer EUR cents. Zero is a hard stop; scoped
ceilings are optional until configured. Conflicts return 409; refresh before
editing again. Origin is checked on writes. The server signs a 30-second command
capability bound to the exact JSON; `/budgets` verifies it and rechecks live
Owner/Admin and current membership after history and queue waiting, inside a
two-second authority fence immediately before the append. Never send a bare asserted member id to the decision process.
The screen at `/org/models` shows reported spending and available amounts and configures ceilings
at desktop and 390px. Phase 4 group administration remains separate.

Model multiplicity stays one, with a positive bounded output limit.
Unknown tariffs and provider tools with unreviewed prices are refused.
Reviewed non-metered MCP tools, including Odoo fixture calls, must explicitly
carry `costCents: 0` in discovery. Free checks and tools still require access.

## Run and test

`@opencrane/models/testing/members` exports `joinMembers(options, people)`.
Options contain `store`, `silo`, optional `auth` with `db`, and optional
`project(event, sequence)`. People contain `memberId`, `role`, optional `email`
and optional `displayName`. Each `member.joined` uses `member-<memberId>`;
email defaults to `<memberId>@example.test` and display name to the member id.
It returns saved `{ event, sequence }` rows in input order. For each row it
applies permissions before calling the projection. It uses `appendEvent` and
does not start the larger model fixture or its gateway.

With `PG_TEST_URL` set to a disposable test database, run the focused accounting checks:

```sh
nice -n 10 npx vitest run libs/models/test/accounting.test.ts --maxWorkers=1
```

`apps/server/src/models-main.ts` is the supervised process entrypoint; the dev
stack supplies its NATS command credentials, projection database, silo/OpenFGA
binding, lifecycle public JWKS file, `TOKEN_ISSUER`, state directory and three ports. On a fresh stream, the model process explicitly
records `installation-default` as the personal paying group; installation may
override it with `DEFAULT_PAYING_GROUP_ID`. Replay never replaces a stored default.
`MODEL_DECISION_URL` and the existing `TOKEN_SIGNING_KEY_FILE`/`TOKEN_ISSUER`
enable the server configuration route. In development its URL defaults to the
existing loopback decision listener, `http://127.0.0.1:43001`; the decision process only needs public JWKS.
`MODEL_UPSTREAM` and `MODEL_KEY_FILE` select the dev-stack stub; the default
production upstream remains OpenAI. Dev-stack startup always selects the stub. Only the public JWKS
is read by this process. The issuer's private signing key stays with the issuer.
`apps/ops/src/worker.ts budgets` runs the projection; the dispatcher enables
settlement when `MODEL_DECISION_URL` is set. An existing dispatcher needs a
controlled subscription rebuild before enabling the new handler.

```sh
bash spikes/s0-1c-real-model-smoke/scripts/fetch-tools.sh
PG_TEST_URL=postgres://postgres:test@127.0.0.1:55432/postgres npx vitest run libs/models/test/gateway.test.ts
```

Fixtures use real NATS, PostgreSQL 17, OpenFGA, agentgateway and a scripted SSE
provider, each with disposable state. The real-call test is disabled normally;
`MODELS_REAL_CALL=1` explicitly enables exactly one call each to Luna, 6.1 Sol and Astra with
`Say OK.`, 16 output tokens and low reasoning (select that test alone).
Never rerun it as a normal gate. [Evidence](../../docs/process/models-evidence.md)
records the authorised call and test qualification.

Licences: agentgateway v1.5.0 Apache-2.0, jose 6.2.12 MIT, zod 4.6.5 MIT;
all other runtime code reuses existing OSI-approved workspace packages. No new
third-party dependency version was introduced. The binary SHA-256 is verified
before every launch; the k3d relay image is pinned by OCI digest too.

P2-3 also verifies the native Codex text request shape through the real gateway:
nullable message ids, input/output text, reasoning summaries, local function
selection, parallel calls and cache/client metadata. Native Sol text turns also
carry strictly checked tool declarations (including namespaces and Lark custom
tools), top-level local custom tools and namespaces, `all_turns` reasoning context and text verbosity. These fields do not relax
the output limit or admit media, hosted tools or stored-history references.

## Per-tool policy (P3-1)

`readToolPolicy` folds the installed server stream; `setToolPolicy` checks live
Owner/Admin plus current event membership and performs one conditional append.
Discovery hints suggest choices, never grant access. Modes bind `connectionId`
and `toolRevision`; changed discovery resets to Block. The existing catalogue
projection replays the same fold. Org settings links each register row to its
Tools & access screen, using the authenticated GET/POST
`/api/org/integrations/:serverId/tools` interface with Origin checks on writes.

`startGateway` adds fixed, operator-reviewed `/mcp/:serverId/:connectionId` routes.
The gateway sends installed tool calls to the models process at `/dispatch/mcp/...`.
Only explicitly credential-free, reviewed tools priced at zero can run. Discovery
and descriptions cannot declare a transport safe. The original JSON bytes stay intact.

`mcpDispatchRouteSchema` accepts `serverId`, `connectionId`, `upstream` (host:port),
`generation` and `revisionHeader: 'x-opencrane-mcp-revision'`. Missing generation or
revision contract denies calls. The operator must qualify that backend: it must compare
both `x-opencrane-mcp-revision` (catalogue digest) and `x-opencrane-mcp-generation`
(exact running instance identity) atomically before tool execution. HTTP 409 never retries.
A declaration in an untrusted tool description is not a qualification.

The final send consumes a signed, process-bound permit. Its request id links to the saved
allow decision and its requester, assistant, conversation, turn and call id. It also binds
silo, exact body digest, policy/tool/catalogue revisions, connection and backend generation.
It expires within two seconds or at catalogue expiry, whichever comes first. The saved
access callback retains the original two-second deadline. Pending permits are bounded to
1,024; expired entries are dropped before issuing another. Restart drops them all.

The final check confirms leadership and current access within the original two-second
access deadline. It consumes each pass locally even on refusal, then conditionally
appends `mcp.dispatch_admitted` to `mcp-<server>` before sending. The expected sequence
covers the same stream as `setToolPolicy`, unpublication and tool-change quarantine.
If Block or a hold was saved first, admission conflicts and refuses. If admission was
saved first, that call may proceed; the later Block applies to later admissions.
Replay never sends a call or restores the process-local pass.

The sender tries admission at most three times. It retries a conflict only when every
new row is another call's admission. It reads only rows after its checked position,
checks access again and keeps the original deadline. Policy, freshness or hold changes
refuse the pass. Admission advances the write position without changing tool rules,
approval revisions or evidence dates. It therefore does not refuse another caller's
access check. The repeat-until-matching access passes have been removed.
The unchanged authority tests keep their original deadlines and volume limits.
Waiting approvals retain their stable policy revision and can obtain a fresh permit.
The final check reads no complete catalogue or conversation history. Only reviewed transport headers leave this
process; permits and caller credentials do not. A substituted backend or generation fails.
Built-in memory uses the same pass, route binding and conditional admission as other MCPs.
The dispatcher signs `x-memory-context` for that pass and sends it only to the backend.
The gateway strips caller credentials and forwards only the one-use pass to dispatch.
Discovery and listing use the recall policy and preserve their original protocol method.
Other hosted images still require image admission and remain refused.
Approvals include `dispatchBinding`, the route hash, in their id. A replaced backend or
generation cannot use an old approval, including a late approval decision.
Hosted image admission, recorded lifecycle generations, configuration acknowledgement and
automatic card cancellation on lifecycle changes remain later design rows. These fixed routes
provide no image admission or installer. The P3-14 shared send gate is not merged; this small
permit check adds no spending gate and can move behind it later.

### Open items

Model and MCP admission share `currentAuthority`: current member/role, team
membership, assistant activation, conversation participation, requester and
assistant grants, and OpenFGA permission checks. Every required event must have
reached OpenFGA before admission. Decision receipts cover the requester, assistant
and team grants, including revoked team grants. Another member's direct grant
needs no receipt for this call.

Legacy model and MCP decisions share one two-second budget for computer credentials, new
computer/conversation events and the access check. The gateway stops waiting
for authorisation after two seconds, so the decision must fit within that limit.
Decisions capture a log position before reading the histories. After reading
them, they watch only the small streams that decide access, using the time left
in the same budget. `decisionActivity` reads only new computer and conversation
events after the captured position. It refuses
participant changes, a closed conversation, changes to the computer's identity or
ready state, and a stop, completion, failure or computer close for the current turn.
The recorded ready computer must match the one that supplied the token check.
Other conversations' computer turn events, file uploads/deliveries/rejections,
posted messages and output reports leave ordinary call access unchanged.
Both activity checks and the shared access check use `outputReportTypes` from
`authority.ts`, including `agent.output_lost`, so their output rules stay in step.

`decisionAuthorityFence` checks only the small member, ownership, assistant,
resource-grant, discovered team and MCP policy streams. It ignores member
invitations, ownership changes for other members, changes to other team members
and direct grants for unrelated grantees. Shared spending checks the caller's
current group membership and waits for that person's changes to reach OpenFGA.
Team grants stay strict because they can supply access to the requester.
The shared `authorityFence` and `conversationAccessFence` keep their existing rules.
Decision checks repeat the activity and access reads together until neither finds
new rows. This catches a turn stop or computer close saved while harmless events
are being checked, before returning a permit. The access deadline stays fixed.
All failures caused by a relevant change retain the exact `Authority changed`
message used by the live-view checks. This design filters unrelated events rather
than retrying a reservation or a single-use approval.

`authorityFence` returns a freshness check with `include(...subjects)`, `head` and
an absolute `deadline`. Its optional fifth argument supplies earlier positions by stream
name. The shared check copies these positions and refuses changes beyond them, keeping
the original start time and caller deadline. Private reply delivery supplies checked
access and scope positions this way; it never watches the conversation stream.
Existing callers still use the starting global position.
`ownershipWriteAccess` also supplies `subjects()`, which returns
a copy of the watched stream names, including groups and grants added during access
checks. Routine allocation uses those names to detect changes during receipt confirmation
without depending on other conversations. Access rules and deadlines are unchanged.
Decision policy, approval and access reads share the
decision deadline. Store retries and budget-queue waits cannot reset it. Discovered
subjects use the same starting position. Before reservation, approval use and
final admission, a relevant change or an expired check refuses the call. A failure
before reservation holds no money. A destroyed request socket or a disconnected
client also refuses the model call before `actor.beginCall`, without holding money.
A failure after reservation releases the unsent hold at zero cents.
No permission result survives a decision. Stream summaries survive, but every
use first reads new events through its own catch-up.

Ask tools keep stricter conversation checks: a posted message or a new turn
invalidates the old approval, as do stops and closes for its bound turn. Decision
approval reads reuse the earlier conversation history, and the final activity
check catches later invalidation. The conditional `approval.used` append still
allows one use only. Approval card listing and human decisions keep their existing
read and write checks.

The tests in `test/decision-fence.test.ts` adapt the event-store probes for #164.
They cover each harmless event and real revocation through model and MCP HTTP
admission, early and late money safety, the computer-token handover, unrelated
projection delays, full-history ordering and single-use approval admission.
They also cover owning and separately granted teams, refusal when history and
access exceed their shared budget, a client disconnecting before reservation,
and a turn stopped or closed while a harmless grant is checked again.
Both routes also run through the real gateway with a decision slower than its
unchanged authorisation timeout. They check that the provider receives no call
and that no reservation or uncertain hold appears after the decision finishes
or after the budget actor checks for expired holds.
The existing gateway and server approval tests cover real gateway forwarding,
late revocation and message invalidation. The tests use disposable services and
scripted providers; they make no paid model calls.

Memory scopes are empty. Personal work retains the installation's paying group;
team turns require an explicit paying-group binding; there is no fabricated
credential/profile. Destination checks can reuse `currentAuthority` and pass the
same fence to include their own policy subjects. This branch does not yet contain
the P3-20 egress route. Counting, race and 100,000-event benchmark results are
recorded in the [authority-read evidence](../../docs/process/authority-reads.md).
Each allow/ask/deny appends `decision.recorded` before forwarding; append failure
denies. A decision is admission, not proof of an observed effect.

`seed-model-grants` reacts to `member.joined` and `assistant.created`, appending
one `grant.given` per active model and grantee. Each command does one conditional
append; conflicts fail for ordered retry. Existing grant history, including a
revocation, takes precedence. Duplicate delivery cannot restore revoked access.
OpenFGA only projects these events; rebuild never manufactures grants.

Existing silos must run the [upgrade command](../../apps/ops/README.robot.md#model-grant-upgrade)
before rebuilding OpenFGA with the updated model and enabling decisions.
The dev-stack startup hook belongs to the separate dev-stack change; no shared
stack files or processes were changed here.

[P3-13 evidence](../../docs/process/p3-13-budgets-evidence.md) records isolated real-service races, replay and UI checks.

P3-19 binds model reservations to `requestId`. The decision's permit joins gateway
usage and budget settlement without reading log timestamps. Normalised gateway
JSONL contains only UUID correlation and usage or bounded failure codes, including
pre-ext_authz JWT failures without an asserted identity. Ingest is idempotent;
event-store failure preserves safe gateway evidence and denies dispatch. Unmatched
model effects raise one security alert rather than charge an unrelated reservation.
The gateway has no retry policy: a lost upstream reply stays uncertain and does
not cause another upstream attempt. The real gateway → recording upstream audit,
JWT/outage, missing observation and replay cases run in
`PG_TEST_URL=… npx vitest run libs/models/test/gateway.test.ts`.

P3-2 adds event-backed single-use approvals at the MCP decision seam. The
`lossless-json-v1` reader preserves number text, sorts UTF-16 keys and refuses
ambiguous keys and malformed Unicode. The original HTTP body is forwarded unchanged.
A reviewed tool's `review` descriptor declares its action, consequence, target field
and complete list of safe scalar fields; missing, extra or nested fields refuse.
Reviews use bounded plaintext `review` and the existing digest. Neither
the model nor browser supplies approval authority or replacement review text.

`approvalCards` includes the saved `turnId` in each card. The browser uses it to
check whether that turn stopped. Callers must supply `approvalRows` containing
the discovered approval request events; this function never discovers them by
scanning the silo log.
`approvalCards`, `readApproval` and `decideApproval` replay approval streams; reads
record expiry/cancellation through conditional appends. With `readOnly: true`, cards
use the same checks to display terminal state without saving or granting retry.
Shared child callers set
`requesterOnly: true` on `approvalCards`. It excludes other requesters before
loading approval history or reading their review. Existing callers retain their
current behaviour. Safe shared approval metadata is deferred to a later contract.
A request is bound to silo,
requester, conversation, logical turn, assistant, server, tool/schema revision,
stable tool rule revision, connection/profile and argument/review digests. Only the original
requester can decide. A current authority fence precedes consumption; audit and a
final fence precede forwarding. A lost acknowledgement burns authority. Consumption
means outcome unknown until a later feature supplies trusted effect evidence.

The P3-1 credential-free connection is the supported fixture here (`profile: none`).
No credential or tool-charge stage is invented: P3-8 owns those, and must reserve
before consumption and audit credential release before forwarding. P3-5 owns native
Codex waiting, grant renewal, notification and continuation; this slice never
redispatches from replay. Ask admission needs no conversation key. Malformed reviews and mismatched digests
still refuse reads and decisions.
The shared gateway fixture is exported as `@opencrane/models/testing` for API tests.

P3-15 adds `readEffect`, `listEffects` and `resolveEffect` for monetary uncertainty.
The command conditionally appends one evidence-backed resolution on the effect
stream; `settle-budget` applies it through the fenced budget actor. Conflicting
observations preserve the largest charge once and flag the disagreement.
Status reads replay safe metadata and evidence references without provider calls.
Lists read only `budget-<silo>` and `effect-<permitId>` for each saved reservation.
They keep reservation order and include settled reservations and unknown holds.
Details and resolutions already read these exact subjects; none of these reads
replay chat history. List and detail reads share a ten-second deadline across
their subject reads and fail closed on expiry. Resolution writes keep their
existing two-second membership check and conditional append.
[The HTTP contract and source evidence](../../docs/process/p3-15-reconcile.md)
cover the screen binding, refusals and remaining live qualification.

## Idle polling

`ingestUsage` accepts a `UsageCursor` as its third argument. The models process
keeps that cursor between 100 ms ticks. Its offset counts bytes after successfully
recorded complete lines. An unfinished line or failed event append is retried.
The gateway only appends to the file. If its size falls below the saved offset,
the reader starts at byte zero again. File rotation and rewrites are not supported.
Unchanged files need no content or event-store reads. A new process reads from the
start; saved event ids prevent duplicate records.

The budget actor remembers reservations with saved uncertainty. `expire()` skips
their repeated timeout checks. A restarted actor checks each old reservation once
and remembers the existing uncertainty. Later usage still records its observation.
`test/idle.test.ts` admits calls before checking unknown timeout outcomes. It keeps
the call identity after expiry and restart, records uncertainty once, and retries
an effect write that fails after the budget expiry write succeeds. The final-check
cases in `test/decision-fence.test.ts` inject turn closure during the single access
check after the audit. Their refusal, release and zero-send assertions are unchanged.
Lost-output reports grant no authority. The existing output-report allowlist
accepts `agent.output_lost` so it cannot refuse an in-flight call or a reader.
Private turn admission keeps its existing small access streams.

## Resolution history and access

`readEffectChange(store, silo, permitId, changeRef)` reads only `effect-<permitId>`
under its own ten-second deadline. It returns the exact saved `effect.resolved`
receipt, or undefined when that change reference is absent. Invalid or ambiguous
records and failed/expired reads throw. It checks the silo, subject, event type,
server source, human principal, matching resolver, permit and reservation.
The strict result contains only `changeRef`, `eventId`, `position`, `time`,
`resolvedBy`, `outcome` and integer `settledCents`. It excludes evidence references,
private call details and progress. The caller must check current access after loading,
including failure. It never reads budget history, appends or applies settlement.

`readEffect` also returns `resolutionReceipt`, using the same record checks as
`readEffectChange`. It is null when no resolution was saved. Exactly one resolution
must exist in the permit's effect stream, and its change reference must match only
that record. Duplicate resolutions, reused change references and invalid records
refuse the read. Existing detail fields stay unchanged. Receipt cents describe the
saved resolution; top-level cents and state describe current money. The detail read
uses its already loaded history and performs no additional stream read or write.
List results and `resolveEffect` writes are unchanged.

`resolveEffect` reads the reservation and effect events with one ten-second history
limit before starting its two-second member access check. The HTTP access callback
starts after history too, and is checked again immediately before the append.
Member removal during history or between the checks refuses the write. After the
member check starts, the command compares the budget stream's latest position with
the last position applied during history. If it changed, the command reads only
new events within the member check's deadline. It checks their silo, applies them
to the budget state and rebuilds the hold's status before making its decision.
A hold released during the first budget read returns `conflict` without saving a
resolution. An unchanged budget needs no second read.
Resolution still makes one conditional append to `effect-<permitId>` with the
caller's expected sequence; a concurrent resolution still conflicts. It never writes budget state.

`test/reconcile.test.ts` covers history ordering, removal immediately before saving,
access-check expiry and a concurrent effect write. `test/actor.test.ts` covers a
lost reservation reply followed by a successful reservation at the next position.

Known follow-up for a later #210 PR (M1): `readEffect`, `listEffects` and
`resolveEffect` still read the whole budget stream once. The ten-second history
limit can refuse these requests as the stream grows. A budget summary or an index
for each hold should replace that full read. This PR only catches up new events
after the initial read. A budget change between that catch-up and the append can
still race the decision within the two-second access limit, as before. Closing
that gap needs an append condition that also covers the budget stream.

`apps/server/test/integrations.test.ts` covers a hold released during the first
budget read and a saved admin role whose OpenFGA admin permission is denied. Both
refusals leave the effect stream without `effect.resolved`.

## Tool activity during access checks

`outputReportTypes` includes `agent.tool_call_started` and
`agent.tool_call_finished`. Neither changes access. The decision activity check
ignores them while still refusing turn closure, Stop and revoked access. The
regressions inject each type during both model and MCP decisions. Omitting
either type makes those decisions return 403. Approved Ask retries also accept
both types and use the approval once. The server's approvals GET regression
adds each type during its access check and expects 200. Removing the matching
entry from `outputReportTypes` makes that read return 503. Chat and computer
facts catch up before the short access check; only new activity is read during it.

Decision checks allow catalogue renewal only when the saved tool rules are unchanged
and the catalogue is still published and current. `confirmCatalogueRenewal` uses
`applyToolPolicy` through a bounded stream summary. The summary reads new events after
its saved position and checks catalogue digests through the existing projection rules.
Its policy revision must be no later than the decision's original position. A failed
check followed by a successful renewal still invalidates the older decision.
Initial personal Memory uses this same check during preparation, loading and delivery.
The original access deadlines, membership and grant checks remain in force.

## Conversation closing reads

`history` includes `conversation.closed` records from the participation stream
when reading conversation facts. It sorts both histories by their saved position.
`decisionActivity` includes both close formats in its existing conversation activity read.
It uses the event store's single indexed query and does not read another authority stream.
Its final check reads only new records and treats a close on either stream as a refusal.
The combined query returns no unrelated entity events or participant changes.
Human approval decisions also check newer records on both streams before saving.
They resume from the saved global event position without rereading messages.
Participant changes do not become message activity. Access checks still use their
own member, participant and grant facts. Older closing events remain valid.
The decision, gateway and approval tests write current closes to participation
streams. Projection replay tests also cover the earlier form.

## Decision activity summaries

Model decisions read `decision-grants` through `readStreamSummary` before the
access check. Each model keeps separate maps for member, assistant and team ids.
A map entry keeps only the latest action, event id and sequence as a compact JSON
string. The event id is needed to check that OpenFGA has applied the change.
The action also records whether a team was ever granted access. The resource kind
and id come from the model stream, after each event is checked against that stream.
The cache does not keep the full event or extra fields that cannot affect the
decision. Revocations without `granteeKind` update all three identity kinds.
Previously granted teams remain known after revocation, so delayed OpenFGA updates
cannot keep their old
access usable.

The check reads changes after the global position captured before catch-up,
including changes saved before the access check opened. History and access share
the original two-second request budget. Compared with #198, PR 2b is stricter
in two cases:

- A relevant grant change saved during catch-up refuses the current call, even
  when the summary includes it and OpenFGA has already applied it.
- An older revoke without `granteeKind` refuses the current call if its id was
  ever granted as a team on this model. The team need not own the assistant or
  currently include the requester.

These rules never add permission. OpenFGA still decides whether the requester
and assistant can use the model. Unrelated typed member grants keep working.
The [model API](../../docs/api/providers.md#model-calls-during-grant-changes)
describes these extra refusals for callers.

### Grant memory budget and queue

The grant cache keeps at most 64 model summaries. It has an estimated budget of
16 MiB across one store in one process. Each summary counts as 256 bytes, and each
kind and id counts as a 160-byte record for a UUID id and a compact record of at
most 51 UTF-8 bytes. Longer ids and records add two bytes for each byte above
those allowances. This also charges longer event ids and sequence numbers.
100,000 UUID grantees fit on one model: 16,000,256 estimated bytes. The count is
per kind and id; a legacy revoke can keep three records for the same id.

Whole grant summaries are dropped, starting with those used least recently. A
summary larger than the whole budget is dropped on its own. The next call reads
that model from sequence 1 to rebuild it. More than 64 active models, longer ids
or more than 16 MiB of cached facts can therefore cause repeated cold reads.
The estimate covers retained summaries; it does not cap active reads, caller
copies or complete service memory. No
permission check skips catch-up to avoid a rebuild.

Each model has its own queue. Calls for that model wait for earlier catch-ups,
including a catch-up whose caller has already timed out. Other models have
separate queues. Each live decision's event-store catch-up read has a ten-second
deadline starting when its queue slot runs. The caller still has only two seconds
and refuses when that time runs out. Background catch-up may then continue. A
later call resumes after the last applied event if the partial summary remains
cached. A cold model may need several attempts to finish. Several earlier calls
can make the total queue wait longer than ten seconds. Queued reads are not
cancelled when their callers time out.

A call is refused before issuing a permit if the saved history ends before the
summary's latest position. Processes must restart after an event-store restore.

`test/decision-grants.test.ts` checks that 100,000 UUID grantees stay cached without
full event payloads. `test/decision-cost.test.ts` checks 10,000 members on one
model and another eight models with 1,000 members each in one process. After
warm-up, two rounds of real HTTP decisions use only later grant reads and finish
within two seconds. It also covers 3,000 grantees, 15,000 edits to one grantee,
revocations before and after the summary read, delayed team receipts and restored
history. `test/decision-fence.test.ts` keeps all #198 refusal and harmless cases,
including zero-cent release after an allow audit and disconnection.

`decisionActivity` uses the auth `computer` summary and the models `decision-chat`
summary. The computer facts include the latest lifecycle event and the requested
turn's first start and first close. Admission requires the same Ready position
returned by credentials, no close, a server-owned first start, and matching thread,
conversation, requester and task. A start from another source cannot grant access;
a close from any source refuses it.

The chat summary keeps events in their saved order, except `outputReportTypes`.
A posted message keeps only `{ conversationId }` in its data. No decision reads
its prose. Each call copies rows up to its captured log position. The
unchanged `confirm()` checks later activity, including approval invalidation.
The shared two-second budget, disconnect check before reservation, watched access
streams and all existing refusal rules remain in place.

The kind keeps at most 64 chats with a 72 MiB estimated memory budget. Each kept
row counts as 1,152 bytes, above the measured UUID row cost of about 1,009 bytes.
This allows 65,536 kept rows: two 10,000-turn chats with creation, message, start
and completion events fit together. Reply chunks do not count because this
summary does not keep them. The shared computer kind has a separate 48 MiB
estimate. Together these allowances use 120 MiB of the 256 MiB heap cap. Model grant
summaries add a separate 16 MiB estimate, leaving 120 MiB for other service work,
caller copies and active reads.
Whole summaries are
dropped in least-recently-used order; individual refusal facts are never removed.
A dropped summary rebuilds from sequence 1. A summary larger than its whole budget
is dropped on its own, leaving other chats warm. Later calls may time out rebuilding
that summary. These are estimates for retained caches, not limits on peak memory
during concurrent reads or complete service
memory. More active streams than the cache can hold can cause repeated rebuilds.
No permissions check skips a catch-up to avoid a rebuild.

After an event-store restore, the server and models processes must restart before
serving requests. Each decision also reads both subjects' latest positions after
copying summary facts, within the original shared two seconds. A position below
its summary's position refuses the call before opening a call. This catches a
restore only while the stream remains below its old position. New events can
pass that position again, so the guard cannot replace the restart. The restart
is part of the restore drill. `confirm()` and its watched subjects are unchanged.

`test/decision-cost.test.ts` drives real HTTP model admission at 10, 100 and 500
older turns with 10 and 3,000 chat events. It counts credentials, activity, access,
reservation and audit reads together. The 500-turn count and long-chat count may
exceed their short equivalents by at most two rows. It also checks cold catch-up,
fresh suspension or closure, start source and all turn bindings without new holds.
The cold catch-up test pauses the first chat read until admission times out, then
waits for that read to finish before checking a new admission on later rows.
A separate real-gateway test delays a saved allow record beyond two seconds.
It checks the 503 refusal, no provider call, the earlier reservation still held,
and a zero-cent `not_dispatched` settlement for the refused call alone.
It also checks that restoring either subject below its summary refuses another
call without holding more money.
`test/decision-activity.test.ts` checks warm reads, removed output/text, saved order
and the captured position. It also checks that an oversized decision summary is
dropped and retains old approval activity when rebuilt. Two 10,000-turn chats
with 600 replies of 300 chunks each stay on tail reads. Existing fence, authority,
gateway and shared-assistant
tests retain their original security checks.

### Decision chat memory measurement

The synthetic reader in `test/summary-memory.ts` supplies a posted message, a turn
start and a turn completion for every turn. Each message carries a distinct
32,000-character prose placeholder. Source rows are not kept by the reader.
Ids are 36-character UUIDs. Events include request, conversation and turn
correlation ids, with strings copied as on decoding. Node 22.23.3 uses `--expose-gc`
and a 256 MiB heap cap. Collected heap with and without the store gives retained
cache bytes, excluding loaded packages. Heap is sampled every 100 rows and at the
end of the build, before the final repeat read. Shorter peaks can be missed.

| Shape | Retained cache bytes | Total heap bytes | Sampled peak heap bytes |
| --- | ---: | ---: | ---: |
| One chat, 10,000 turns, unbounded | 30,275,336 | 64,426,712 | 89,749,528 |
| Two chats, 10,000 turns each, budget enabled | 60,547,128 | 89,576,120 | 113,902,064 |
| 64 chats, 10,000 turns each, budget enabled | 60,546,592 | 89,011,352 | 191,209,456 |
| One oversized chat, 23,000 turns, budget enabled | 3,248 | 27,929,664 | 129,964,440 |

The two 10,000-turn chats stay warm. The 64-chat run keeps two chats; older ones
are dropped. The oversized chat keeps no summary and rebuilds next time; its peak
includes that full build before dropping it. These figures measure one kind at a
time, without simultaneous catch-ups or a live models service. The computer
measurements are in the auth README.robot.md. The server chat kind uses its own
32 MiB estimate and counts compact report positions separately.

A repeatable command from the repository root is:

```sh
nice -n 10 npm run measure:summaries:memory -w libs/models -- chat 2 10000 1
```

Arguments are kind, number of streams, turns per stream and turns per thread.
The last number matters only for computers. Add `unbounded` to disable the memory
budget in this measurement; it does not change a running service's settings.
Use `chat 1 23000 1` for the oversized rebuild.

`NODE_DEBUG=opencrane-summary` logs each rebuild from sequence 1. Larger active
working sets remain tracked in #256. The remaining
whole-log report and approval reads are tracked in #253, #254 and #255. These
sites are outside this change. Fresh-install qualification remains in #63.

## Codex tool request fixtures

The MCP schema uses Codex 0.159.2's camelCase metadata keys inside `params`.
It requires `threadId` (1–200 characters) and `callId`, checked with
`isToolCallText` from the events package. The call id has 1–200 characters and
contains no Unicode control, format, surrogate, private-use or unassigned
characters. Unsafe ids are refused before they can enter a decision event.
The thread must match the signed turn. When present,
`x-codex-turn-metadata.thread_id` must match too. Unknown metadata fields are refused. Client capabilities are an object with at most 32
entries and 16,384 JSON characters. Turn metadata allows at most 32 scalar entries.
Client info and progress strings are at most 200 characters. Session and item ids
have 1–200 characters; window ids have 1–402. Turn metadata strings are at most
2,000 characters.
Argument numbers keep their original text. Duplicate keys are refused.
History catches up before the two-second access check.

`test/fixtures/codex-0.159.2-tools-call.json` copies the saved 6 October 2026
wire capture. Its bearer presence marker was removed; it contains no credential.
`codex-0.159.2-follow-up.json` is the full follow-up body captured on the same date
from computer image `127.0.0.1:5001/opencrane/computer:p317` (image id `sha256:5cfe0d46972df36f2a2b3d2a6b09b78c10944ba8f6233b687a9501ed1dc58e1c`).
The image reported `codex-cli 0.159.2`. The saved probe was changed only to retain
each model body rather than shorten its input, then run with:

```sh
docker run --rm --network none --entrypoint sh \
  -v /tmp/p3-5-pr2-probe.mjs:/tmp/probe.mjs:ro \
  127.0.0.1:5001/opencrane/computer:p317 \
  -c 'codex --version >&2; node /tmp/probe.mjs flag never'
```

Both servers were local stubs inside this disposable container. No paid model
was called. The model-route test changes only `probe-model` to the signed model
and adds the required output cap. The fixture itself is the complete captured body.
It proves the optional function-call `namespace` (at most 200 characters) and
string or text-array function output. Extra item fields remain refused.

### Caller-supplied call ids and the computer proxy

The signed turn token identifies the thread and turn. It has no call id or tool
name claim. The decision service therefore cannot prove that a call id belongs
to a particular Codex call. Adding a tool name to a decision would still let a
forged request reuse the id with the same tool.

The backend spec, section 3.4 steps 1 and 4–5, assigns caller authentication and
forwarding to the computer proxy in PR 4. That work must prevent a shell process
from choosing another live thread or call id before the browser relies on the
`turnId` + `callId` join. It needs a test where one call is refused and a forged
Allow request in the same turn reuses its id: the forged request must not add an
Allow row to that call. Legitimate Ask retries must still keep several decision
rows for the same call. The computer image wire check now runs this refusal as UID 1001 against the real proxy.
It gets 401 before reaching the gateway and cannot read the caller file or use its
control socket. The caller check must stay in place for this join to be trusted.

The credential-free computer route keeps `_meta` unchanged. Odoo metadata handling
remains a separate decision before #53.
The session, window and nested session ids do not decide OpenCrane access here.

### Repeated tool-name headers

The MCP route uses HTTP `extAuthz`. agentgateway v1.5.0 copies only the first
value of each listed request header in that protocol. `addRequestHeaders` therefore
sets the decision request's `mcp-name` to all supplied values, joined with commas.
The existing comparison with the body then refuses duplicates, including repeated
identical names. No refused request reaches the tool server. Valid single-header
requests still keep their original body bytes and public headers.

## Member reads

A new owner counts only after `member.ownership_confirmed` matches the saved
appointment. `currentMembership` reads the person's own member stream and the
ownership stream. `currentOwnershipMembership` also reads other appointed members'
confirmations when a command needs the full owner list. The ops worker uses
`ownershipConfirmationHandler` to save the confirmation.

Invitation acceptance uses these membership checks to recheck the sender's authority.
The server owns the [bound invitation checks](../../apps/server/README.robot.md#bound-invitation-checks).

`readActiveMember(..., requiredRole = 'member')` checks events, ownership and IAM once.
`'admin'` requires Owner/Admin; reads use no `authorityFence` or conversation activity.
`readActiveMember` and `groupMembership` accept an optional last argument that checks
whether OpenFGA has applied a saved event. `readActiveMember` passes the event type
as well as its ID, so the server can recognise a pending first-owner ownership event.
Memory reads use the check to avoid asking about
the same event twice in one request. The next request checks again. Other callers
ask OpenFGA directly; spending and write deadlines remain unchanged.

## Confirmed model and tool refusals

A model decision whose member or assistant model permission is denied carries
`reason: model_access_refused` in its HTTP 403 body. Membership, assistant and
conversation access must all have been confirmed before this reason is used.
Other denials keep their existing reasons. A confirmed denial still takes
priority over an unavailable permission check. The refusal holds no money and
sends nothing to the provider. The computer keeps the reason for the failed turn
so the chat can explain that model access was removed.

The decision service adds `x-opencrane-decision: refused` to its 402 and 403
answers, including the error path. MCP backend reply policies remove this header
from tool-server replies. They do not run for an authorisation refusal, which
never reaches a backend. The computer proxy forwards no caller-supplied marker.
`test/gateway.test.ts` checks both paths with the real agentgateway: a refused call
keeps the marker with no upstream call; an allowed call whose tool server forges
the marker loses it, while its status and body stay unchanged. A malformed tool
call checks the decision error path too. The marker proves refusal before sending;
a body or `x-request-id` alone does not.

## Allow-only turn tools

The computer proxy sends `x-opencrane-tool-mode: allow` from the turn's saved tool
mode, rather than accepting it from the caller. The gateway forwards the header to
the decision service. If the current policy is Ask, `mcpPolicy` returns a
`policy_block` denial before any approval card is created. Requests without the
header keep the existing Ask flow. Unknown and repeated mode values are refused.
The real gateway test covers Allow changing to Ask with no new tool request or
`tool.approval_requested` event. No paid model call is made.

Invitation acceptance reuses `authorityFence` and `currentMembership`.
Their store arguments accept the read methods they use, allowing the server's
join command to keep its small store contract. `history` and membership reads
need `readStream`; the access check also needs `head`. Their behaviour is unchanged.

## Waiting tool calls

Computer Ask calls (`x-opencrane-tool-mode: ask`) create approvals with a 15-minute
expiry. Retries carry `x-opencrane-approval-id` through the gateway and may consume
only that approval. A changed approval or an Allow policy refuses the retry.

A retry carries the approval id from its first call. The decision service computes
that id from the current tool review, arguments and turn before writing anything.
A mismatch is refused and creates no approval card. The existing approval remains
bound to its original action.

Approval card reads accept an inclusive `fromSequence` from the caller’s current join.
`readApproval` also returns `requestPosition`, so decisions can refuse an older request.

Approval reads also return `conversationPosition`, the last conversation record checked
for request invalidation. `decideApproval` requires those checked facts from
`readApproval`. It checks only later records and the current tool policy, confirms the
small access streams, and checks later activity again before its conditional append.
The append expires with the access deadline. The server reads the review before that
short check, so older messages cannot consume it.

## Historical computer losses and initial model grants

A saved `computer.lost` marks pending usage for review only while it remains the latest computer
lifecycle event. It applies only to reservations saved earlier in the event log.
A newer reservation or a later claim makes the old loss a no-op. SQL handler receipts
still record successful no-ops. Event positions, rather than clocks or reused
computer ids, establish which reservation came first.
Initial model grants check current membership for people and personal assistant
owners. Removed members get no grants from older creation events. Existing grants
and revocations remain unchanged. Tests are `actor.test.ts`, `loss-backfill.test.ts`
and `grants-backfill.test.ts`; settlement history remains covered by `reconcile.test.ts`.

Provider bindings read history before the two-second authority check and make one category-conditional append with `historyChecked`. Moves require both creation receipts, manage permissions and reviewed revisions. The default reaction never replaces a recorded choice or pause. Ordinary-call activation remains unavailable.

`providerDependencies` receives the read database from the provider route.
`provider-routine-presence.ts` captures `head('routine-*')`, requires the routines
checkpoint to cover it, and reads only the latest position for the silo with
`ORDER BY position DESC LIMIT 1`. It reuses `routines_silo_position`.
It checks generation, checkpoint coverage and category position again before returning.
Unrelated checkpoint progress is allowed. `routines.position` remains the captured
category position, including when duplicate outcomes leave a row's position unchanged.
Any saved row gives `unsupported`; a caught-up empty table gives `absent`.
No definition, instruction, count or routine history is fetched. The reader saves the
requested provider's creation record separately for its permission check. Failed or
expired provider inventory and dependency preparation still reach current member and
provider permission checks before a fixed unavailable error. Invalid saved provider
history follows the same order. Routine execution and destructive-operation blockers
are unchanged.
Tests: `apps/server/test/provider-routine-presence.test.ts` and the existing provider suites.

The chat-default command takes the silo from the checked installation. It uses
position zero for the first choice and the saved position for a replacement.
A move checks permission on both connections and records the old connection's
revision. Both public actions for setting the silo default use the same status
as the provider list. They require a reachability pass and a passing model
answer. The chosen model must also be supported and enabled. Binding commands
find saved ids across actors on the same provider. A different actor or changed
choice returns a conflict. After append, `readEventAt` checks the stored event before
returning its receipt, including duplicate recovery. The automatic default calls the
private binding command with `system:seed-provider-default`; public command schemas
reject its colon. Only automatic selection follows the first verified provider.
An owner or admin can choose any ready connection with an enabled chat model.
For a `provider.models_selected` trigger, the handler requires that exact event in
its provider history before considering the automatic choice. A missing event
throws so the dispatcher retries. Verification before model selection can still
finish without a choice; a saved choice or pause remains final.

`apps/server/test/provider-binding-guards.test.ts` covers concurrent same-id requests,
actor reuse, the reserved reaction id, explicit initial defaults, independent source
and target access checks, key references, registry support, access rechecks, history
ordering and changing reads, pause preservation, replay and status reads after role loss.
Its fixture initialises both provider and routine projections. Each history-fault test
requires a successful dependency read before withholding or changing saved history.
It uses disposable NATS and OpenFGA plus PostgreSQL with `PG_TEST_URL` set.

The shared provider append helper reads the event at the returned position before
returning a receipt. It checks the silo, subject, command id, actor, event type and
request data. A binding and a configuration request that reuse one command id
cannot both report success. The request for the other operation returns a conflict;
status GET reports the operation that was saved. A missing saved event refuses the
receipt as unavailable. This check also applies to verification records.

The binding guard tests cover both save orders with an append barrier, status
recovery, retry access expiry and revocation, failed appends and individual saved
event identity checks.

## Memory recall capabilities (P4-12 PR 3a)

Only `/mcp/memory/server` receives signed `x-memory-context` from the shared dispatcher.
Before issuing a pass, ext_authz checks
live turns, requester/assistant `mcp_server` grants, and Allow recall policy.
Recall also requires current `memory_read` grants for its selected scope.
Claims bind silo, requester, assistant, computer/generation, conversation, turn, thread,
operation, selected scope, private content class, call/decision ids, body digest and event position.
`dispatch` binds the pass SHA-256 digest, backend generation, schema digest and policy revision.
The backend compares the signed revision with current policy and the generation with its
configured instance. It consumes each pass digest once, before any asynchronous rights check.
Its bounded process-local cache retains consumed digests until expiry. Contexts issued before
that backend started are refused too. The dispatcher also consumes every pass before checking
it, including refused attempts. Neither process retries a consumed call.
The server verifies ES256, issuer, audience, expiry within two seconds and body/thread binding,
then rechecks live rights and policy. Only an explicitly recorded `restricted` turn is allowed.
Legacy starts without a mode, `memory_free` starts and shared-only contexts are refused.
Both `memory_read` and `mcp_server` need current recorded `grant.given` events for
the requester as `member` and the assistant as `assistant`, as well as OpenFGA permission.
For memory reads by a team assistant, a recorded `team` grant to its owner group can
also supply requester rights after current recorded membership and OpenFGA membership checks.
A revocation without a kind removes both matching identity kinds. Leftover OpenFGA
permissions and grants for another identity kind cannot replace these recorded grants.

### Notes and group recall (P4-12 PR 3b)

Choices come from the server-recorded assistant: the requester's person scope,
the bound assistant's notes, and a team assistant's owner-group scope. Another
group membership or another assistant owned by the requester cannot expand this list.
A personal assistant must belong to the requester. A team assistant requires current
recorded owner-group membership and OpenFGA permission, including for personal recall.
Inactive assistants and pending membership removals refuse before any fact query.
Only small assistant, member, team and grant streams supply these access checks.

Discovery and listing need the recorded MCP grants and current live audience, but
do not read facts or require a personal memory grant. Recall checks the selected
scope's operation grants separately at both gateway and backend admission.
Ordinary personal assistant threads receive the reviewed Recall, Remember, Correct
and Forget tools. Isolated native descendant callers remain disabled. Shared source
references do not grant access to personal writes.

The earlier recall-only work was built before the personal command path merged.
Personal remember now uses that path, as described below. Server-recorded shared-only
execution and shared agent writes remain separate work. A caller's `shared_only` claim
is still refused; shared execution input isolation is not established.

Review follow-ups now cover fractional-second expiry, independent discovery
version/name headers, and the issuer's two-second cap and shorter caller deadline.
Reversed lifetimes also fail through future issuance or expiry; that check is redundant.
The remaining snapshot-filtering and independent recorded-identity/closure guard
cases from verify1 remain follow-ups. The earlier qualification limits below still apply.

Source checks on 9 October 2026: PASS for `npm run lint` (including Knip),
`npm run typecheck`, `npm run check:events` (99 types) and `npm run lint:changelog`.
Both five-file targeted runs passed 164 tests with `PG_TEST_URL` set. An additional
MCP-only run passed 34 tests after revocation checks gained fresh signed passes.
Final checks of the changed TypeScript files and the models package also passed.
All lint, typecheck and Vitest commands used `nice -n 10`. Dependencies were installed
with `npm ci`; NATS and Lychee use the requested shared-tool symlinks.
The test commits precede implementation. The full root suite and live fresh-install
qualification are NOT RUN. PR #299 was still unmerged at this receipt, so this branch
uses its source and needs rebasing onto main after it lands.

### Review correction evidence

The regression tests were committed in `692b5c0e` before the fix in `4cadf010`.
The real-service run returned HTTP 200 for both an absent recorded memory grant
and a legacy mode-less turn, where HTTP 403 was required. Both now refuse before
any fact query. The successful fixture records `restricted` explicitly.

`test/memory-context.test.ts` checks a well-formed wrong-key signature, issuer,
audience, algorithm, required and bounded claims, lifetimes, independent request
bindings, strict recall arguments and request limits. `apps/server/test/memory-mcp.test.ts`
checks backend identities and starts, current permissions and revocations, missing
keys, concurrent access and activity changes, the original deadline, the complete
thread proxy → real gateway → backend call and model header removal.

The global `contextPosition` is recorded in the signed context. It is not a
content-context generation or a set of per-grant positions. Current recorded
access is checked again at both admission points. Network isolation of the backend
and fresh-install journeys remain NOT RUN. A matching signed context can be used
directly at the backend while it is still valid. This does not establish complete
section-3 qualification of the memory specification.

Final checks use `nice -n 10`. The targeted tests run twice with
`PG_TEST_URL=postgres://postgres:test@127.0.0.1:55432/postgres`:

```sh
npx vitest run apps/server/test/memory-mcp.test.ts libs/models/test/memory-context.test.ts apps/server/test/memory.test.ts apps/server/test/turn-tools.test.ts libs/auth/test/tokens.test.ts --maxWorkers=1
npx vitest run libs/models/test/codex-mcp.test.ts -t 'forwards captured Codex bytes' --maxWorkers=1
```

These runs cover 157 tests and one selected external MCP test per run. The full
root test suite and live fresh-install qualification are not part of this correction.

## Provider turn contracts before activation

P4-22 row 4 is split. This first change records and signs provider identity and
preserves it in reservation replay. `turnSchema` requires `providerId` and positive
`bindingSequence`. The separate legacy parser remains available before switch-on.
Any token supplying either field must pass the required schema. Admission compares
both fields and any recorded model with the first `computer.turn_started`.
Ordinary model calls with provider claims are refused before any hold, including
when they match the recorded turn. The gateway still uses the deployment key.

Remaining work: migrate with separate resumable commands and build a switch-on
command that cannot strand running turns. Managed dispatch
also needs the real gateway proof and provider/key checks from row 5. There is no
switch-on command or retirement in this first change.

`test/provider-turn-contract.test.ts` uses real NATS, PostgreSQL, OpenFGA and the
pinned gateway with a recording upstream. It checks zero holds and sends for bound
or incomplete tokens, unchanged legacy traffic, matched issuance and reservation
replay with the original cents and tariff. Set `PG_TEST_URL` to a disposable server.
Fresh-install migration, paid calls and retirement remain NOT RUN.

`test/provider-turn-guards.test.ts` checks a signed pass with both provider fields
missing from a bound turn. It also checks each provider, position and model mismatch
before the later managed-call refusal. Malformed claims must fail before the
decision checks the turn's recorded activity. Issuance must refuse a changed task.

`test/provider-turn-replay.test.ts` feeds incomplete provider pairs straight to
budget replay, without using append validation. A real NATS test records usage
with a non-zero cost, delivers it twice, restarts the budget actor and delivers it
again. It checks one saved settlement and unchanged provider, model, payer and
price-table fields. It sends no provider request.

`currentMembership` accepts a separate history deadline for reads before a write access check.

[`seedOwnership`](../../docs/api/ownership.md#migration-and-replay) uses up to
five attempts at server startup and after a token claim. Each attempt starts a
new ten-second read limit and uses the event store's own append limit.
`seedDevelopmentOwnership` shares one ten-second limit across reads, waits and
writes. It waits up to 100 milliseconds after a competing write, then reads the
owners again before trying to save them.

New owners need `member.ownership_confirmed`: see the [ownership contract](../../docs/api/ownership.md).

`currentAdmission` supplies the most recent admission and current role to Account
and assistant setup. It keeps the last admission, latest role event and ownership
confirmations per member. A separate index groups ownership events by appointee.
Each read applies new member events first and then new ownership events so a
confirmation can find the appointment it names. The role follows the same rules as
`currentMembership`. The result grants no permission. The server checks access separately.

`currentMembership` reads only the named member and ownership streams. It returns
that member’s role and the events needed to check their access. Pending appointments
need the matching confirmation in that member’s stream. `currentOwnershipMembership`
reads each other successor once to calculate the complete owner set. It keeps
historical successors out of the positions used for write access checks. Their
later ordinary role changes cannot remove ownership.
`activeMember` can reuse a membership read completed before the write check. It
refuses a saved removal or insufficient role before reading stream positions, so a
position read outage cannot replace that refusal. It then compares both saved stream
positions before checking current permissions and applied receipts. A position change
or an expired two-second window refuses the write.
When a caller has already started its write check, membership reads use that same
deadline. They never start a new ten-second history window.

## Recorded tool failures and approval actions

The [approval API](../../docs/api/approvals.md) explains tool failure records and approval actions.

## Personal remember admission

The signed capability can name `remember`. Its scope stays the requester's person scope.
Group and assistant-notes writes return `agent_person_scope_only` even when grants and
shared recalled references are valid. Both requester and assistant need recorded `memory_write` grants and current OpenFGA rights;
a read grant cannot supply write permission. Ask and Block policies refuse the write.
Public discovery lists Recall alone. Personal chat offers can include the four reviewed
Memory tools. Each write still requires evidence for every loaded fact reference. Older
Recall-only installations keep working without a Remember policy.

`memoryRights` returns a final check that reads saved grants, current permissions and tool
policy again. It reuses the conversation history already read. The server calls it before
the conditional append, with the capability's original deadline.
For remember, repeated checks retain the original `decisionAuthorityFence`. They refuse
relevant access changes even when a removed grant has already been restored.
The returned `writeAuthority` gives the server this same check and its original deadline
for the store's `checkAccess` option. It watches the assistant, member, grant and relevant
team streams already selected by the rights check; no conversation stream is added.
Reads still
take a fresh access snapshot. Neither path adds conversation history to the access check.
It uses the dispatcher's `confirmDecisionAccess` loop. Access and later activity
checks repeat until both see no new events. A harmless admission cannot hide a
revocation saved while it is read. The original deadline still ends the check.
It watches small access streams and checks later turn activity separately. It does not add
conversation or memory-content streams to the access snapshot. The server's signed recalled
references and command checks are described in `apps/server/README.robot.md`.

## Shared child records

`conversationParticipation` builds initial joins from a parsed creation record.
`conversationHistoryPosition` returns child creation for shared history and the current
join for other chats. Authority still uses the current join. Neither helper reads history.

## Private turn memory preview

`memoryRights` returns a `confirm(deadline)` function for preview reads. It checks saved grants, current permissions and tool policy again using the conversation history already read. The final short check never reloads that history. Turn starts do not grant access or refuse a memory read.

## Memory reference validity

`memoryReferences(rows, silo, scopeId, custody, checkedAt?)` checks metadata and key status without
reading fact text. It keeps the first metadata for an equal revision, as the projection does.
It reads version-1 corrections as replacements, retaining all historical dependencies.
It refuses cycles and keeps legacy corrections or
tombstones unusable. Missing or damaged custody raises an error. Private turn previews omit
references that cannot be checked. Discovery offers recall only until trusted records cover
every loaded memory reference.
The event reader and the server's projected Recall reader use `checkMemoryReferences`.
Both supply the current identity, expiry and links retained from every revision.
A direct tombstone returns `erased`. A fact whose source has changed is invalid.
A supporting fact with quarantined text still needs a usable revision key.
Neither path opens supporting text. A saved permission decision cannot stand in for
a live key check.
The optional `checkedAt` is a timestamp in milliseconds for nightly selection at its
intended boundary. Other callers check the current time on each `current` call.
`current(reference, at?)` also accepts one timestamp for an individual check, including
all dependencies. Recall uses it to save the same time that it checked before appending.
Withdrawal can exclude expiry while checking saved evidence; it still rejects missing
revisions, replacements, tombstones and invalid dependencies.
Revision selection uses the same `shouldReplaceMemoryRevision` rule as the projection
and nightly scanner. The scanner supplies metadata-only custody because it opens no keys
and dispatch stays disabled; live readers still use real key status.

## Turn admission after the recorded switch-on event

`provider-turn-routing` keeps the current binding for each dependant and task,
while `provider-call-mode` keeps the silo's switch-on marker and latest personal
paying group from `budget-<silo>`. Admission uses both facts from the same
incremental read. Its final mode check reads only later budget rows, so an ordinary
personal start reads each new budget row once. It never reads the whole budget
stream or uses a wildcard for budget facts.
The routing summary reads new provider events before new-turn admission;
it does not retain the full history. Turn admission reads it before the short
payer check. An own binding, including a pause, takes precedence over the default.
Before the marker exists, saved choices do not alter ordinary traffic.
The decision service requires both provider claims after the marker exists.
It rechecks mode before opening a call and returning a permit. Other provider
configuration changes do not invalidate unrelated calls. Provider-bound model
calls still refuse on the deployment-key route, so they cannot spend on its key.
The managed-only gateway, startup fallback-key refusal and safe switch-on command
are not built in this slice. This marker has no production command or reaction.
`apps/server/test/provider-turn-admission.test.ts` checks selection, pause precedence,
missing choices and original choices on replay and closure. The provider contract
test checks old-token refusal through the real gateway before any hold or send.
Fresh-install migration and managed dispatch remain NOT RUN.

## Exact streams during model decisions

Model decisions read mode from the exact silo budget stream. They never read the
provider category. They load chat, computer and mode history before starting the
short access check, then read only new activity before reserving and returning a
permit. A provider-bound pass must match its recorded turn and still refuses on
the deployment-key route before issuing a permit. Switching on advances the budget
stream, so an old budget writer cannot append a reservation across that change.
If only switch-on records followed its last position, the actor moves past them
and retries a settlement or another budget change once. It refuses new holds,
including after replay, without stopping releases, expiry or later settlements.
Any change from another budget writer still stops the old actor. It reads only
events after its saved position when checking an append conflict.
Retrying a spending-limit change checks the caller's access again within its
original deadline. A refused change does not stop settlement of existing holds.
The actor compares the client's expected revision with `state.sequence`, the last
budget event shown in replies and the projection. Its private `sequence` includes
switch-on records and is used for conditional appends. Skipping a marker changes
only that writer position. An access-expired limit change or a refused reservation
therefore leaves the reported revision valid for the next spending-limit change.
A saved budget event advances both positions and makes an older client revision
conflict. `test/actor.test.ts` checks retries with the projected revision, with and
without an open hold, and after switch-on refuses a reservation.
A decision audit uses a fresh command id and `historyChecked: true` against zero.
No earlier event can share that new command id.

## Recorded draining before managed calls

P4-22 row 4d is the first split of the remaining migration work. It provides
`GET` and `POST /api/org/providers/:providerId/drain`. POST accepts `commandId`,
`action: start | cancel`, `expectedRevision`, `expectedProviderSequence` and
`expectedDrainSequence`. GET supplies both positions, the current revision,
`draining` and `enabled`. Both operations require current Owner/Admin membership,
provider management permission and the applied provider creation receipt. POST
also requires the trusted Origin. Status uses the existing changes GET URL.

Starting a drain requires a current reachability pass, a passing model test
and at least one enabled model. The server reads those facts from the provider
events. It returns HTTP 403 with `connection_not_ready` if any is missing.
Each command makes one conditional append to `provider-*`. A same-id retry returns
the original receipt, even after cancellation. Changed arguments or a different
administrator conflict. A stale position or revision conflicts. Configuration
history is read before the two-second access check. Cancel writes a new event;
it cannot undo switch-on or return managed traffic to a deployment key.

The recorded drain stops new turn admissions and is checked again after payer
reads. Already recorded turns can renew passes, make more calls and close through
their original path. Spending checks and settlement keep the original payer,
model and tariff. Switch-on ends draining when its event is replayed.
The drain has no timer and no process-local setting. Replaying
provider events restores it. Calls do not append provider events.

Migration preparation reuses separate commands: create an explicitly named
connection; save its existing key through secret custody; select its existing
models; record explicit silo default task bindings. Each command has its own id,
receipt and status read. A failed step resumes by that id; it does not repeat earlier
steps or alter grants. An automatic first-provider default is not proof of the
old deployment key's identity. The operator must record the intended choice.

The safe switch-on command below now checks legacy turns and migration choices.
A pending legacy admission can still append later, but cannot reserve or send after
switch-on. Concurrent reservations refuse switch-on. Managed gateway startup,
fallback-key refusal and switch-off remain unbuilt. Retirement remains unavailable.
Fresh-install migration and managed dispatch are NOT RUN.

Source receipt, 10 October 2026: `fe7bf89d3113cdac4f446f8c6aa9bf7d9634c085`.
Linux worktree after `npm ci`; disposable NATS, PostgreSQL and OpenFGA;
pinned gateway with a recording upstream. This is not a fresh customer install.
PASS: all three changed test files, twice, 42 tests each; `PG_TEST_URL` set.
PASS: full lint, root typecheck, Knip, event catalogue and changelog checks.
Logs: `/tmp/p4-22-pr4d-final-pass-{1,2}.log` and `/tmp/p4-22-pr4d-*.log`.
NOT RUN: full root suite, fresh-install journey, paid calls and independent review.

Drain writes also check `expectedGlobalSequence`, captured before reading history.
This keeps switch-on on the budget stream from racing the drain append. A definite
conflict retries only while the original access deadline remains valid. Each attempt
checks the original provider position, switch-on state and caller access again.
Unrelated activity, such as `computer.ready`, can therefore finish without refusing
the drain. A provider change or switch-on still refuses it. Unavailable append results
are not retried by this command. Draining remains on provider streams, so already
running legacy calls can still hold and settle money. Switch-on on the spending
stream always ends draining.

## Restack checks after the exact-stream correction

Date: 10 October 2026. Source: `1db16002b7c711172d6eeec5420985845e88bad0`.
Replayed only the four original drain commits onto `47cd8db0` from
`work/p4-22-pr4c`. The rebase finished. Kept both the mode and drain tests,
alongside the merged role, group-participant and memory documentation.
Environment: Linux, Node 22, local worktree, disposable NATS and OpenFGA,
PostgreSQL test server at `127.0.0.1:55432`, and a recording gateway.
This is not a fresh customer install.

PASS: all three changed test files and both unchanged authority files. Also ran
`libs/event-store/test/history-checked.test.ts`. The first six-file batch had
65 passes and one payer-race fixture failure. Updated its trigger to wait for
the payer read after the mode read; all 13 tests in that file then passed.
All 66 distinct tests passed across these runs. The authority guards passed once.
The new race test saves switch-on immediately before the drain append, gets a
conflict and checks that only the switch-on event was saved. Running legacy calls
still settle their original charges during drain.

PASS: changed-file ESLint, root typecheck, event catalogue (101 types), Knip,
changelog, dependency direction, Markdown and offline links. Tests set
`PG_TEST_URL`; tests and source checks use `nice -n 10`.
Logs: `/tmp/p4-22-pr4d-restack-tests.log`,
`/tmp/p4-22-pr4d-restack-admission.log`,
`/tmp/p4-22-pr4d-restack-lint.log` and
`/tmp/p4-22-pr4d-restack-typecheck.log`.
NOT RUN: full root suite, another full root lint on this restacked branch,
paid calls, independent review and fresh-install migration qualification.
The base branch's full lint passed before the restack.

## Checks after the settlement correction

Date: 10 October 2026. Source: `ed645fb6cd922f5421b4a0a279f02fa9d8b31bb7`.
Replayed only this branch's seven commits from `c38546b3` onto `00da8fde`
from `work/p4-22-pr4c`. The rebase finished. Compared the old and new commit
ranges: the drain code is unchanged. Conflict resolutions keep main's approval
notes, the parent's settlement tests and this branch's drain tests.

The actor and its tests match the fixed parent. Both authority files match main
and are unchanged. Holds saved before switch-on can settle, release or expire on
the same actor. Draining still records no budget event and leaves running calls
on their original path.

Environment: Linux, Node 22.23.3, local worktree; disposable NATS and OpenFGA,
PostgreSQL at `127.0.0.1:55432` and a recording gateway. This is not a fresh install.
Tests set the documented test-only `PG_TEST_URL`, use `nice -n 10` and one worker.
The event catalogue check passes with 104 types.
PASS: one six-file batch passed all 69 tests. It ran all three changed test files,
both unchanged authority files and `libs/event-store/test/history-checked.test.ts`.
The 100,000-event authority guard and the switch-on settlement races passed.
PASS: root typecheck.
PASS: full root lint, Knip and changelog checks. Lint reports 15 existing warnings
and no errors. No production code changed after these checks.

Logs: `/tmp/p4-22-pr4d-settlement-restack-tests.log`,
`/tmp/p4-22-pr4d-settlement-restack-lint.log`,
`/tmp/p4-22-pr4d-settlement-restack-typecheck.log` and
`/tmp/p4-22-pr4d-settlement-restack-events.log`.

NOT RUN: full root suite, paid calls, fresh-install managed-provider qualification
and another independent review. The switch-on command and managed gateway remain
unfinished.

## Restack after the spending-limit revision fix

Date: 10 October 2026. Restacked source: `59931d5f`.
Replayed only this branch's eight commits from `00da8fde` onto `0199abaa`
from `work/p4-22-pr4c`. The rebase finished. README diagram conflicts retain
main's member-access description, the parent's spending-revision description
and this branch's draining description. Production additions and removals match
the previous drain branch at `5e99e5d5`.

The actor and its tests match the fixed parent. Both authority test files match
main and remain unchanged. The parent's narrow money verification returned LAND.
No new money behaviour is added by this restack.

Environment: Linux, Node 22.23.3, local worktree; disposable NATS and OpenFGA,
a recording gateway and PostgreSQL at `127.0.0.1:55432`. This is not a fresh install.
PASS: all three changed test files, once, 48 tests. The run sets `PG_TEST_URL`,
uses `nice -n 10` and one worker. PASS: event catalogue (105 types), changelog
and Markdown checks. The fixed parent passed full lint, typecheck, Knip and both
seven-file test runs, including the unchanged authority files.

Logs: `/tmp/fix-307c-restack-314-tests.log`,
`/tmp/fix-307c-restack-314-events.log`,
`/tmp/fix-307c-restack-314-changelog.log` and
`/tmp/fix-307c-restack-314-docs.log`.
NOT RUN on this restack: another full lint or typecheck, full root suite,
paid calls or fresh-install managed-provider qualification.
The switch-on command and managed gateway remain unfinished.

## Private connection custody (P3-8 PR 1)

`src/connection-custody.ts` stages immutable Opaque Secrets through a private loopback
`kubectl proxy`. It accepts one namespace, private HMAC keyring and shared private journal
directory. Names identify the silo, installed connection, profile and generation. Labels also identify
the user, server and purpose. A keyed check (HMAC) covers those fields, the operation id,
expected sequence, deadline and material. Retain older
key ids while their generations exist. Results contain only status and exact identity.
`connection-stage-journal.ts` reuses exclusive 0600 provider-file writes, then flushes files
and their directory. It stores the operation id, reference, expected sequence, deadline and first UID and version.
A separate create claim is flushed before POST. Only its first writer sends the create.
If the reply is lost before the UID/version is saved, recovery returns `conflict` unless
an exact identity from an independent create reply is supplied. Matching bindings,
material and HMAC alone never establish the original UID. A retry never sends another
create, even when the original object has disappeared.

The journal stores no material or verifier and cannot activate a connection. Deletion
checks stored contents and sends both UID/version preconditions. It saves the exact
identity for the deletion check before DELETE. `deleted` requires a later GET returning
404. A finaliser can leave the token readable after a successful DELETE; that returns
`unknown`. After restart, a pending deletion checks absence first. If the original object
is still present and its exact identity and bindings verify again, DELETE can retry with
the original preconditions. A changed version, including a finaliser change, is never
adopted. Conflicts and unknown outcomes retain material. A 404 never proves failed activation. The candidate reconciler described below requires
a conflicting profile event to prevent late appends before cleanup. No routes, event writes or material releases are registered.

Checks adapt OC1 commit `10abd0ef6`, `kubernetes-mcp-connection-secret-store.ts` and
`mcp-connection-material-verifier.ts`. [The original AGPL-3.0-or-later notice](src/connection-custody.NOTICE)
is retained. No dependency was added. [The accepted design](../../docs/specs/phase-3/p3-8-p3-9-personal-connections.md)
owns the plan. Tests use synthetic material and a local HTTP fixture. Live Kubernetes,
custody-only namespace permissions, encryption at rest, backups, restore, power-loss and
fresh-install journeys remain NOT RUN. Deployment wiring belongs to later work.

## Budget stop state (P3-14 PR 1, part of #55)

The actor and projection share one fold. `limits` keep relevant configuration
ids when values are repeated; `stops` keep ids, positions and all reasons.
`stoppedWork` keeps known conversation/turn ids and their first stop reference.

When reported spending reaches a limit, the next paid call records all
binding reasons in one exhaustion event. Other replies already in progress
can finish. An explicit zero ceiling or a reduction to the amount already
spent stops affected work immediately. A higher limit or a new UTC period
allows fresh work. Replaying old estimate-based refusals keeps the original
turn closed without reducing the balance for new work.

`beginCall` saves a newly refused conversation/turn under an existing stop with one
`budget.exhausted` append carrying `{ stopId, work }`. It uses the current expected
sequence and rechecks access before writing. It adds no history reads and creates
no new scope stop. Repeated refusals of a saved identity append nothing. The fold
requires that stop id to exist, keeps the first reference and restores it on replay.
`budgetStopId` returns that reference for saved work or the active stop for new work.

Refusal messages use the reasons under that stop reference. They name the silo's
daily or monthly cap, the paying group's cap or the assistant's cap. Several caps
appear only when those saved reasons apply to the refused work. A recovered limit
does not change the reason shown for an already stopped turn. The real-NATS tests
in `test/budget-stop-message.test.ts` check these messages and their saved reasons,
including zero ceilings, several causes, unrelated work and replay after recovery.

`reserve` and `admitDispatch` check stops in the actor queue. Admin summaries
include saved stops and known turns. Rebuild projections on upgrade.
The shared final gate covers models, tools, memory and provider verification checks.
Cancellation, queued messages and participant notices follow later.

`test/budget-stop.test.ts` proves isolation, lowered/zero ceilings, relevant
recovery, unchanged edits, settlement, rollover and replay with real NATS. It also
checks refusal persistence without reads, access rechecks, stale-writer conflicts,
both configuration/reservation orderings and the first assistant ceiling boundary.
`libs/events/test/budget-refusal.test.ts` checks the strict stop-reference shape.
`apps/server/test/integrations.test.ts` checks its PostgreSQL rebuild and admin read.

## Pending computer control

`decisionActivity` includes a copied control summary. Initial model, tool and memory
admission refuses pending control. Its bounded activity check detects intent
arriving during authority checks, without reading the whole computer stream as an
access subject. `approvalActivity` shares the turn and control checks for approve
and retry. It does not read spending history or provider mode. Model and memory
admission keep their provider-mode checks through `decisionActivity`; this split
does not change their money checks. Explicit denial remains allowed. Tool and memory
sends also pass through the budget actor before tool-rule admission.
Memory discovery checks recall once and uses the same checked catalogue to decide
whether to list remember. `toolDecision` supplies the existing review, mode and zero-cost
rules for both. The backend repeats its own access check; write confirmations still
read current policy. The slow-read regression keeps the original two-second lifetime.

## Exact tool review

`reviewToolPolicy` accepts one exact catalogue and all tool choices. It reads the server
history once before the two-second membership check. It conditionally appends one
`mcp.server_reviewed` event. Saved retries compare the event type, actor and full input.

## Personal instance commands and reads (P3-10 PR 2, first part)

`mcpInstanceCommand`, `mcpInstanceStatus` and `mcpInstanceChange` take the checked
binding/member separately from an exact instance/profile/server reference.
Saved starts use `startupAccessGeneration`, the positive integer version of the
profile's startup access material. The fold checks it as part of the fixed instance id.
They read only that instance before checking current membership. Reads use
`readActiveMember`; writes use `authorityFence` over small membership streams and
one conditional append to the instance. No conversation history is read or watched.
Stop binds the expected sequence, run and original start. An unchanged retry returns
its original receipt even after a later run. Changed payloads conflict.
After an append, the command reads the returned position and checks the saved silo,
subject, command id, event type, principal and exact stop payload before returning a receipt.
This also applies when concurrent duplicate recovery returns another request's position.
Change reads report applied intent for that original reference, never current readiness.
A missing change is unknown. Missing instance history is refused without terminal proof.
Status excludes workload addresses, Pod ids and credential material; expired waking
intent reads as unavailable. Wake always refuses `profile_or_admission_unavailable`.
The server now exposes these commands through member HTTP routes.
Commands may omit `runGeneration`; a new command uses the current run and an
unchanged retry uses its saved original run. Explicit runs remain checked for internal callers.
`McpInstanceRefused` distinguishes foreign or missing references, conflicting input
and unavailable profile/admission prerequisites. Unexpected dependency errors stay unavailable.
`mcpAdminInstanceStop` checks the owner or admin role before reading another member's
instance. It loads the instance, membership and ownership histories before the two-second
write check. Instance history has a ten-second limit; membership and ownership histories
share a separate ten-second limit. The write check watches
`member-<adminId>` and compares it with the prepared membership position. An Admin's
stop does not watch `ownership-<silo>`, so another person's ownership change cannot
refuse it. A caller using the Owner role also watches `ownership-<silo>` and compares
its prepared position. Both roles still need current permission and applied access events.
The final check refuses an acting admin's demotion or a change to an Owner's authority.
The event records `admin_stop` and the admin's human principal. One conditional append
saves it. An unchanged retry returns the saved run and sequence after later runs.
`mcpAdminInstanceChange` checks the role once, then returns only stops made by that
admin. An owner's start or stop and another admin's stop remain unknown to the reader.
Both admin routes accept opaque ids only; the server supplies silo, actor and run.
`mcpInstanceWorkerRegistration` checks the fixed identity, original start, run,
workload digest, known Pod UID and exact revision before issuing a worker pass.
`mcpInstanceObservation` accepts the checked registration separately from report input.
It rechecks saved facts, rejects changed retries and saves one conditional append.
The append deadline uses the worker pass's remaining lifetime. Replacing the worker
cancels pending backoff and prevents later publish attempts.
It checks the saved result before returning a receipt, including duplicate recovery.
Reports store their checked `expectedSequence`; older observations may omit it.
No membership or conversation streams decide this internal worker permission.
Admin stop commands complete the command part of design row 2. Credential actions stay closed.
No worker runs a saved stop yet.
Every MCP continues to use the shared hosted installation path.

Source checks, 11 October 2026: `03e136e4f8080b154bee7b35fd2e45bafbd2cd88`.
Environment: Linux worktree after `npm ci`; disposable NATS, PostgreSQL and OpenFGA.
This was not a fresh install. Tests-first commit `07a944f6` failed all ten new tests.
PASS: both final focused runs, 277 tests each; `PG_TEST_URL` set, one worker, `nice -n 10`.
PASS: full lint, typecheck, event catalogue (116 types), Knip and changelog checks.
Both authority test files are unchanged. No full root suite ran.
Logs: `/tmp/p3-10-pr2-final-tests-{1,2}.log`, `/tmp/p3-10-pr2-lint.log`,
`/tmp/p3-10-pr2-final-typecheck.log`, `/tmp/p3-10-pr2-events.log`.
NOT RUN: independent review, HTTP journeys, live Kubernetes and fresh-install qualification.

## Final MCP send checks — 11 October 2026

Runtime source: `a6e08fd1`, rebased onto `ef6e3420`. Linux, Node 22.23.3,
disposable NATS/OpenFGA, local PostgreSQL and a recording upstream; no paid calls.
PASS: clean npm ci, requested binary links, lint (warnings, no errors),
workspace typecheck, check:events (115 types), Knip and lint:changelog.
PASS: two final 21-file batches, 889 tests each, in 224.55 s and 180.74 s.
Both used the supplied PG_TEST_URL, nice -n 10 and one worker.
Failing tests were committed before their fixes. The two authority tests are unchanged.
NOT RUN: full root suite, fresh install qualification, independent review and hosted CI.
Logs: `/tmp/p3-6-pr2-tests-rebased-{1,2}.log`, `/tmp/p3-6-pr2-lint-rebased.log`,
`/tmp/p3-6-pr2-typecheck-rebased.log` and `/tmp/p3-6-pr2-red-*.log`.

## Checks for Block during final MCP access reads

Date: 11 October 2026. Runtime source: `18bb3606`, rebased onto `eb67de6e`.
Environment: Linux, Node 22.23.3, local worktree, disposable NATS and OpenFGA,
the supplied PostgreSQL test server and a recording upstream. This is not a fresh install.

FAIL before the fix, as expected: the regression in `61881db0` saved Block through
`setToolPolicy` after the MCP position read, while a member-position read waited.
The upstream received one request. PASS after the fix: the same test records zero
upstream requests and HTTP 403. The test commit precedes the fix.

PASS: the first seven-file batch passed 270 tests in 704.54 seconds. It includes both
changed files, both unchanged authority guards, decision races, gateway and memory-context
checks. The opt-in paid-provider test was skipped. PASS: both changed files passed again,
46 tests in 146.53 seconds. Both runs used the supplied `PG_TEST_URL`, `nice -n 10` and
one worker. The authority files and their limits match main.

PASS: full lint (16 warnings, no errors), workspace typecheck, event catalogue
(121 types), standalone Knip and changelog validation. No dependencies were added.
NOT RUN: full root suite, fresh-install qualification, paid calls and hosted CI.

Logs: `/tmp/p3-6-pr2-review-red.log`, `/tmp/p3-6-pr2-review-green.log`,
`/tmp/p3-6-pr2-review-tests-{1,2}.log`, `/tmp/p3-6-pr2-review-lint.log`,
`/tmp/p3-6-pr2-review-typecheck.log`, `/tmp/p3-6-pr2-review-events.log`,
`/tmp/p3-6-pr2-review-knip.log` and `/tmp/p3-6-pr2-review-changelog.log`.

## Checks for ordered MCP send admission

Date: 11 October 2026. Runtime source: `b056dcfbd845d2041862b8704e3cf58728caea10`.
Rebased onto `d7e253aa`; the rebase finished and main is an ancestor.
Environment: Linux, Node 22, local worktree, disposable NATS and OpenFGA,
the supplied PostgreSQL test server and a recording upstream. This is not a fresh install.

FAIL before the fix, as expected: Block saved during the terminating access pass
still sent one upstream request. The regression commits `3b51b2d5` and `a0623e25`
precede implementation `81afabcd`. PASS after the fix: Block before admission
returns HTTP 403 and sends zero upstream requests. Admission before Block allows
that call and refuses the next one. Two competing calls on the same tool both succeed.
Admission records leave the approval revision and tool choices unchanged on replay.

PASS: the first targeted batch passed 1,067 tests in 26 files in 477.85 seconds.
It includes `mcp-dispatch.test.ts`, `codex-mcp.test.ts`, projection `mcp-evidence.test.ts`,
both unchanged authority guards, `decision-fence.test.ts` and all event-schema tests.
PASS: the three changed files passed again, 57 tests in 212.15 seconds.
Both runs used `nice -n 10 npx vitest run`, one worker and the supplied `PG_TEST_URL`.
Both authority test files still match main exactly.

PASS: full `npm run lint` (16 warnings, no errors), workspace `npm run typecheck`,
`npm run check:events` (123 types), standalone `npm run lint:unused` (Knip) and
`npm run lint:changelog`. All ran under `nice -n 10`.
The first lint run found two extra Markdown blank lines from the rebase; the corrected
full run passed. No production code changed after these checks. No dependency was added.
NOT RUN: full root suite, paid calls, hosted CI and fresh-install qualification.

Logs: `/tmp/p3-6-pr2-order-red-final.log`,
`/tmp/p3-6-pr2-order-boundary-red.log`, `/tmp/p3-6-pr2-rebased-green.log`,
`/tmp/p3-6-pr2-admission-tests-{1,2}.log`, `/tmp/p3-6-pr2-admission-lint-final.log`,
`/tmp/p3-6-pr2-admission-typecheck.log`, `/tmp/p3-6-pr2-admission-events.log`,
`/tmp/p3-6-pr2-admission-knip.log` and `/tmp/p3-6-pr2-admission-changelog.log`.

## Personal bearer commands (P3-8 PR 2, part of #49)

`saveBearerConnection(store, binding, memberId, custody, input, material, db)` is internal
orchestration, with no HTTP route. `memberId` comes from authenticated server context.
Input names `action` (create/rotate), serverId, connectionId, profileId, changeRef,
expectedSequence, expectedGeneration and a fixed appendUntil UTC millisecond deadline.
Material is separate, bounded to 1–8192 UTF-8 bytes, and never returned or logged.
Only reviewed, published remote servers in personal account mode are accepted here.
Hosted and company profiles remain outside this slice.

The orchestration reads history and checks membership before staging with PR 1 custody.
It then starts a fresh membership check and calls the append-only command. This command
makes one conditional append; it never writes custody or a read table. It checks the
saved server revision again and stops append retries at the earliest access, stage or catalogue expiry.
Only member, ownership and member/server control streams participate in the short access check.

The operation id hashes silo, subject and changeRef. History retains retry identity beyond
NATS deduplication. A retry must recover the same private material and exact identity and
match the saved payload. Confirmed appends are read back and compared before returning.
Unknown appends retain custody; these commands never delete it. Explicit candidate cleanup
and bounded live scanning are described below. `foldConnection` keeps old or incomplete
records unavailable and new profiles `saved_unverified`. It reads no secret store and starts
no work.

The existing `profile` event field holds the opaque profileId, never an editable label.
The stream is `connection-<member>-<server>-<profile>`. Identity verification,
release, broker, HTTP routes, UI and fresh-install qualification remain NOT RUN here.
Tests use real NATS/OpenFGA and disposable PostgreSQL, with a custody boundary fixture;
the existing custody tests separately exercise the private HTTP adapter.

## Personal revoke and admin disable (P3-8 PR 3, first part of row 3)

`changePersonalConnection(store, binding, actorId, input)` is exported for the personal
revoke HTTP route. Admin disable remains internal.
The binding and actor come from authenticated server context. Strict input names action
(revoke/disable), userId, serverId, profileId, changeRef and expectedSequence.
Revoke requires the current owner and the profile stream revision. It appends
`connection.revoked` with reason `owner_requested`; replay leaves the profile unavailable.
An admin cannot revoke someone else's personal profile through this command.
Disable requires a current admin, an existing saved profile and the member/server control
stream revision. It appends `connection.disabled` with reason `admin_disabled` on
`connection-control-<user>-<server>`. This blocks every profile for that member/server.
Only a later explicit admin enable could remove it; no enable command exists here.

Each command makes one conditional append. The original change reference recovers its
confirmed receipt after a lost reply, but changed retry details conflict. Membership is
checked once after preparation on both new requests and retries. Saved-history and
target failures wait for that permission decision, so a refusal takes precedence.
The final freshness and deadline checks still guard the conditional append.
No token is read or returned, and neither command deletes one.
Save checks the control stream before staging and again in its short access check.
It captures the `connection-*` category position before the final control and profile
revision checks. Its one native conditional append requires that category position to
stay unchanged. The category includes both profile writes and admin blocks, so a disable
that commits first refuses a later save, including create and new-profile reconnect.
A save that commits first remains covered by a later disable. The profile revision check
follows the category read, so competing rotations and owner revoke still refuse stale saves.
A concurrent change to any other connection also refuses this save; the caller can retry.
Other event categories do not cause an append conflict. This uses the existing store
contract without another event or a new event-store API. The shared database lock now
also keeps staging and cleanup apart; the event-store condition still stops late publishes.
Profile history stays outside the short access check. Conversation access checks are unchanged.

Regression tests pause the real append after the final check, finish disable, and then
resume create, rotation or reconnect. Separate tests disable after the final blocker read
and remove the owner or demote the admin during profile reads, on first attempts and retries.
The fixtures use real NATS, OpenFGA and PostgreSQL. Custody stays behind a test adapter.

## Staged connection candidate cleanup (P3-8 PR 3b, Part of #49)

`reconcileConnectionStage(store, db, custody, stage)` checks one supplied private stage.
It returns `retained`, `deleted`, or `absent` for a saved generation no longer in custody.
The live connection cleanup reaction calls it. Replay never calls it, and it performs
no provider call or release.
OAuth histories and private attempts are retained for their separate workers, including
after local revocation. Bearer cleanup cannot retire those copies.

Saving and cleanup both use `withConnectionStage` with the same silo/member/server/profile
lock name. The PostgreSQL advisory lock waits at most 1,000 ms for acquisition,
including the pool wait and PostgreSQL round trips. This matches the shared projection
pool's one-second connection wait. The deadline never restarts. Brief worker scheduling
delays can exceed the former 100 ms budget even with an idle connection and no lock holder.
It stores no business state. Missing or failed coordination refuses staging and retains
cleanup candidates. Profile history, custody work and lock waiting precede the save's
short access check. The authority implementation and volume tests are unchanged.
The helper keeps a command refusal inside the callback before PostgreSQL releases the
lock. An unlock failure, timeout reset failure or lost session returns that same refusal
object. Successful work still throws `Connection coordination unavailable` if coordination
fails. The regression uses the real `pgDb` adapter with a synthetic pool and client to
exercise each failure for both refused and successful work.

Under the lock, cleanup recovers the exact identity from the private journal, verifies
all custody bindings and reads fresh profile history. A current reference is always kept.
An expired append deadline alone proves nothing. At the stage's expected profile position,
cleanup conditionally appends `connection.operation_closed` and reads it back. If a delayed
save arrives first, closure conflicts and material stays. A lost closure reply also retains
material; the next run reads the saved closure and does not append another one.
Deletion requires a later profile position with a valid current generation, saved revocation
or accepted closure. That saved conflict makes a delayed conditional save impossible, even
after a worker loses its lock. A current generation with another reference or a revocation can
therefore retire an old stage. The custody adapter still sends both UID and resourceVersion
preconditions. A conflict, missing record or failed read returns `retained`, without
copying dependency errors or adopting a replacement identity.

This is the first bounded cleanup part under the approximately 600-line review target.
Automatic revoke/rotation reactions are described below. Credential injection remains
planned and must share the cleanup lock. Bounded scanning and journal reconstruction
are described below. The caller must
supply a trusted private stage, never browser input. All credentialed routes stay closed.

P3-8 PR 3c adds the strict `connection.operation_closed` event. Its id hashes silo, subject,
event type and the closed operation id. Its principal is always `system/models`.
The fold keeps the saved generation and reference when a replacement closes. It records the
closed operation id and generation, so a retry refuses before staging and a fresh rotation
skips that generation. The private journal pins Secret names permanently: closing generation
2 means the next rotation stages generation 3. Closing a first create leaves its profile id
unavailable; a fresh connect needs a new id. No adapter or access-check change is needed.

Tests use real NATS and PostgreSQL with a local HTTP Secret fixture. They cover exact
removal, changed UID/version, unknown and current references, lock contention, fresh
reads under the lock, store/read failures and a delayed publish delivered at deletion.
Fresh-install, live Kubernetes and provider qualification are NOT RUN. This does not
complete row 3 or #49.

## Free tool calls and stopped renewals (P3-14 PR 3; Part of #55)

Every MCP send, including memory discovery, recall and remember, obtains
`budget.call_dispatch_admitted` through the existing actor queue. Only reviewed
zero-cost tools qualify for `model: mcp-zero-cost`; no reservation is created.
The one-use pass holds the decision id, body hash and recorded turn's payer,
requester, assistant and generation. The existing conditional tool-rule admission
still follows budget admission. Both must succeed before the sender writes upstream.
A budget stop before budget admission refuses the send. A later budget stop cannot
recall that permission. A user Stop or Block before tool-rule admission still refuses it.

Ask checks budget stops before opening or consuming an approval. Stop after
`approval.used` burns that approval and receives no budget send permission.
The saved computer turn's stream position also checks earlier applicable stops,
even after rollover or a ceiling increase. It comes from server admission, never
from the caller's token. Native descendant calls remain disabled.

Model calls pass that same original position to `reserve` and `admitDispatch`.
The actor checks it inside the reservation queue before issuing a permit. This also
refuses free turns that never attempted a call while their spending limit was stopped.
Renewing a token does not change the original position. A new turn started after
the limit rises can obtain its own hold and send permission.

`mcp-dispatch.test.ts` exercises refused free passes, untouched free turns and renewed
tokens through `/v1/responses`, using the real gateway and a recording upstream.
It also records budget admission before tool-rule admission and saves a user Stop
between them to prove that the call never reaches upstream.

`turnBudgetStop` uses the same budget fold for renewal. Its first history read runs
before the short membership check; later checks read only new budget events.
The personal-payer summary and both authority test limits remain unchanged.

## Safe provider switch-on (P4-22 PR 4e; Part of #104)

`providerSwitchOn` is the only production writer of `provider.managed_calls_enabled`.
It captures the global position, then reads incremental provider, budget and computer
summaries before starting the short authority check. It validates all active bindings
outside that check. One conditional budget append uses `historyChecked` and
`expectedGlobalSequence`. A definite conflict retries within the original access
deadline after checking access and the original state again. Provider and budget
changes, including reservations and settlements, still refuse switch-on. Computer
changes that affect legacy turns also refuse it. Readiness and work reports do not.
Only computer events after the original position are read during those checks.
The budget summary also keeps unresolved reservation and dispatch identities.
Computer loss, turn closure and reservation expiry do not clear them.
Only a confirmed settlement or zero-cost release clears a hold or send; an unknown
outcome keeps switch-on refused, including a retry after a lost switch-on reply.
A validated dispatch with no reservation and exactly `model: provider-reachability`
is free, so it does not count as outstanding spending. Its admission record remains
for access, stop and single-use checks. No settlement is invented for old history.
Every reserved dispatch and every other unreserved send still needs saved settlement
evidence. Other unreserved sends have no completion writer yet and remain refused.
These history reads precede the short access check.

`apps/server/test/providers.test.ts` follows real reachability, a consented model test,
model selection, an explicit default, drain and switch-on, then replays projections
and retries with a new event-store reader. Unresolved paid tests and ordinary
unreserved sends refuse until confirmed settlement. The original switch-on fixture
seeded reachability evidence directly, so it never created the dispatch that blocked
fresh installs. A separate test keeps reserved reachability dispatches blocked.
The event schema is unchanged. The saved provider position also identifies the drain
used for a retry: no drain change can save after switch-on.

A legacy start already waiting to append can finish after switch-on. Existing decision
and budget checks refuse its claimless pass before any hold or upstream send. A drain
alone is not proof that every pending admission has finished. Summaries read no keys
and perform no provider requests. Calls use the managed route after the models process
restarts with custody configured and its fallback key setting removed.

The HTTP tests use real NATS, PostgreSQL, OpenFGA and a recording gateway upstream.
They refuse open holds after computer loss and admitted sends after turn closure,
including sends without a reservation. Expired holds and unknown settlements stay refused.
A released hold and a settled paid send each allow the command to complete.

PR 4f adds command-specific settlement, release, duplicate usage, redelivery and
restart/replay proofs in `apps/server/test/provider-switch-on.test.ts`. Controlled
barriers place completion after the captured history position and conflicting
settlement immediately before append. Both refuse with 409. A retry after unchanged
settlement or release returns the original receipt, including after a lost reply.
Late uncertainty that reopens a hold makes the retry return 403 without another marker.
The status GET still returns the historical receipt; refusal does not undo switch-on.
The retry checks the global position too. Reopening a hold between its budget read
and access check returns 409. A later retry reads the reopened hold and returns 403.
An accepted zero-cent release with non-dispatch evidence clears reopened uncertainty
when no final amount conflicts. Settlement saves that release once. Redelivery,
a new actor and event-store reader, and projection replay preserve the zero hold.
Conflicting usage amounts keep the full reservation held and switch-on refused,
even if the release was accepted before those amounts arrived.

Replay uses a new event-store reader and budget actor, restarts the HTTP server, and
rebuilds the PostgreSQL budget projection. Original payer, tariff, charges and mode
are preserved, with no new holds, dispatch admissions, provider requests or custody
reads. Actor startup may record its usual budget-period event. This is an isolated
test fixture, not models-main startup or fresh-install qualification. Paid calls,
dev-stack switch-on and a journey are NOT RUN.

## Catalogue watch and dispatch holds (#48 PR 3b, first split)

`mcpCatalogueWatch` runs beside the active models dispatcher. Startup holds every
configured server until the first real capture succeeds. Startup alone does not record
a failed check or invalidate approvals. One check per server runs at a time, for at most
32 distinct servers.
`tick` schedules checks 30 seconds before expiry, at least one second apart. Each attempt
has a 30-second deadline, followed by at most two seconds to save failure. Three
consecutive failures stop automatic retries; attempts wait five seconds between failures.
Replacing the process creates a closed watch and recaptures, including the same digest.
Removing a previously successful watch saves a failed check before dropping its state.
If that save fails, the watch stays held and recovery retries approval invalidation.
All removed watches close before any save starts. Unfinished captures and unresolved
drift holds keep their bounded slots. Fresh startup still records no invented failure.
Stopping aborts discovery. Late results cannot append success or release its hold.
Dispatch also checks expiry by time, without depending on a running timer.
Renewal checks the previous expiry again after the event store replies. If evidence
expired during capture or append, the watch saves a failed check and then renews it
before allowing calls. This advances the saved approval revision even when nobody
read an approval during the gap. Uninterrupted renewal keeps that revision unchanged.

The watch closes dispatch before appending drift or failure. A failed drift append leaves
that process held. Successful unchanged checks can recover a freshness pause only after
failure was saved; they retain the newer approval revision. Saved drift and local drift
holds clear only through the restoration rules below. Existing `mcp.tools_changed`
records retain both snapshots.
The models process retains its existing database leader check. No conversation access
stream, authority implementation or authority test is changed.

This watch split does not implement in-process route replacement or instance-start
observation. Acknowledged restoration and saved reload cancellation are described below.
The current routes reload by restarting the models process. A successful recapture of
unchanged, unexpired definitions keeps the reviewed publication and its acknowledgement.
Recapture of an independently restarted backend still needs instance lifecycle
wiring. The gateway delivery helper now provides exact receipts; background delivery
and live generation admission remain separate work under #45.
Fresh-install qualification is NOT RUN. The rest of row 3 remains PARTIAL.

### Watch checks, 13 October 2026

Runtime source: `a3543e19d5e9fccebcbde49843ee1ffb0e5136f4`, based on `c92db7f9`.
Environment: Linux worktree, clean npm ci, disposable NATS/OpenFGA fixtures, the
supplied PostgreSQL test database and recording HTTP upstreams. Not a fresh install.
The tests-first commit is `d94d0b74`; its expected FAIL was the missing watch module.
PASS: initial four-file batch, 94 tests; both final changed-test batches, 45 tests each.
The capture tests also passed twice after replacing the fixture's unchecked JSON cast.
All used `nice -n 10`, one worker and the supplied `PG_TEST_URL`.
PASS: full lint (18 warnings, no errors), workspace typecheck, final models/server
package typechecks, event catalogue (132 types), Knip and changelog validation.
Both authority test files and the authority implementation match the base.
NOT RUN: full root suite, hosted CI, paid calls and fresh-install qualification.
Row 3 remains PARTIAL for the omissions above.
Logs: `/tmp/p3-6-pr3b-tests-{1,2,3}.log`, `/tmp/p3-6-pr3b-lint-final.log`,
`/tmp/p3-6-pr3b-typecheck.log`, `/tmp/p3-6-pr3b-{models,server}-typecheck-final.log`,
`/tmp/p3-6-pr3b-{events,knip,changelog}.log` and `/tmp/p3-6-pr3b-capture-final-{1,2}.log`.

## Recall evidence during an access check

`decisionActivity` accepts prepared and loaded `agent.memory_context_recorded` events
as progress. Invalidated or ended evidence for the checked turn refuses its next
confirmation; another turn's evidence does not. The server records recall evidence
before replying through the existing one-use memory dispatch. No access streams are
added. Complete loaded-reference checks on every dispatch remain separate work.

## Publication preparation (P3-4 PR 2a; Part of #45)

Publication commands save one exact review reference and return the original saved position on retry.
`prepareGatewayConfiguration` is an explicit internal operation, with no worker registration.
It saves reviewed MCP entries, source positions and a digest on `gateway-config-<silo>`.
It rereads after competing conditional appends. The renderer below adds fixed model/memory routes.
Delivery and acknowledgement are deferred to the next parts. Replay calls no preparation.
`gatewayConfigurationCurrent` rejects changed sources or a replaced gateway record.
Each new generation keeps the other servers' entries from the last saved generation.
Only the server being prepared needs its latest intent. This lets two replacement
intents prepare in order even when both were saved before either preparation.

## Saved gateway configuration renderer (P3-4 PR 2b; Part of #45)

`renderGatewayConfiguration(record, settings)` returns `configBytes` (a UTF-8 Buffer)
and `configDigest` (the SHA-256 of those exact bytes). It checks the saved record with
`gatewayConfigurationSchema`, its record digest and every member's fragment digest.
Settings supply listener ports, a plain HTTP loopback decision URL with an explicit port,
issuer, key file path, optional model upstream and egress URL, and the internal memory route.
The function reads no files, environment, clock or random values. The key stays in its file.

The existing `gatewayConfig` and `mcpRoute` builders keep startup output unchanged.
Each saved member supplies one exact POST route. Its CEL rule permits only one
`tools/call` method header and one non-Block name from that entry. Joined header values
prevent repeated headers from matching. Tool names must match `[a-zA-Z0-9_.-]{1,128}`.
Unknown names and entries with no enabled tools have no allowed rule.
The renderer refuses duplicate server ids, paths, route names and tool names, including
collisions with memory. Personal and company account modes are refused.

HTTP ext_authz uses fixed `x-opencrane-gateway-generation`, `x-opencrane-record-digest`,
`x-opencrane-server-id`, `x-opencrane-connection-id` and `x-opencrane-review-revision`
expressions. These replace caller values in the authorisation request. Outbound headers
use the existing fixed list; saved entries cannot provide header names or expressions.
Changing one entry changes the complete record digest in every MCP route. Other routes
remain byte-identical apart from the required global generation and record digest.

`test/gateway-renderer.test.ts` checks deterministic replay, fixed routes, generated rules,
digest and input refusals, and private-data canaries. Pinned-gateway file loading, zero
dispatch counts for refused names/methods, duplicate-header handling and spoof replacement
are NOT RUN here; they remain PR 2c to keep this change near 600 lines. Runtime rule
enforcement is not established by comparing configuration text. No delivery, reload,
witness, acknowledgement, worker or admission change is included. Fresh-install
qualification is NOT RUN.

## Root spending allowance (P4-8 PR 4, first part; #90 and #93)

`BudgetActor.setRootAllowance(binding, fresh?, deadline?)` checks existing spending
and records the run allowance. It derives rootId as SHA-256
of JSON `[silo, conversationId, turnId]`. Identical retries return the saved record.
When supplied, `fresh` runs inside the actor queue, before returning a saved root,
and immediately before the allocation append. Every event-store publish attempt repeats
the same callback, including transport retries after a switch-on conflict. The append
also receives the original absolute `performance.now()` deadline; retries never renew it.
The shared actor append passes its supplied access callback to the event store for other
checked budget writes too. Recovery and accounting writes without a caller access check
keep their existing rules.
`test/root-append-retry.test.ts` fails the first publish without saving it. It checks
that member removal or expiry prevents a later attempt from saving a root, both directly
and after a switch-on conflict. Deadline tests move the clock without waiting two seconds.
`beginCall` takes the optional rootId as its fourth argument. Rooted turns
must match every saved identity field. The saved root position replaces admittedAt.
`rootTotals` uses lifetime charges. A root with no remaining allowance refuses
further paid calls, including on replay. No estimate or security alert accompanies
a normal overrun. Previous explicit stops remain permanent.
Tests in `libs/models/test/root-budget.test.ts` use real NATS and PostgreSQL.
`BudgetActor.stopRoot(rootId, reason, subject, position)` accepts requester_stop,
turn_ended, access_revoked and routine_stop. It reads the source with `readEventAt` under a separate
ten-second deadline before queueing. Inside the queue it checks the saved root,
silo, event type, stream and relevant turn, computer and person ids. It records
sourceSubject, sourcePosition and sourceEventId. Invalid or unavailable evidence
returns the fixed `Root stop evidence refused` error and appends nothing.
The first saved stop is returned on valid retries, including a later different reason.
Only member Stop counts as requester evidence; the budget Stop form is refused.
Routine Stop reads and folds history only through the saved `routine.run_stop_requested`,
`routine.paused` or `routine.retired` event,
within that same ten-second deadline and before entering the actor queue. `foldRoutineHistory`
checks the source's occurrence, routine root, input, turn and revisions against its saved due.
It retains each completed run while reading history. A repeated completion must match that
original run before it is ignored, so it cannot replace or block Stop for the current run.
The due's conversation, turn, frozen owner, assistant and payer must match the budget root.
Owner pause and retirement evidence must come from the recorded current owner, name the occupied
run in `affectedRun`, retain definition/schedule revisions and increment control revision once.
An admin pause uses those same run/revision checks and reason `admin_requested`.
`root-stop-evidence.ts` validates member and ownership history strictly before the pause
with the existing membership calculation. It requires a joining event before any role change
used as proof. The actor must have been an active Owner/Admin.
Later demotion or removal cannot invalidate that saved prohibition. Malformed, foreign,
missing or later role evidence refuses; cleanup does not require current IAM access.
The due's `rootId` is a routine reference, not the allocated budget root id.
Later edits or reassignment do not replace those frozen facts. Both owner and admin sources
use `routine_stop`, retaining the exact source reference and the first saved budget reason.
The server owner command saves intent. Its separate internal cleanup operation reuses
exported `readRootStopEvidence` and calls `stopRoot` for an existing allocation.
The bridge supplies its two-second cancellation deadline to this reader, covering both
source lookup and routine history validation. Other callers retain the ten-second default.
Routes and subscriptions remain later work; execution remains disabled.
Chat turn close, completion or failure counts as turn-end evidence. Requester removal
or close on participation, or requester removal on member, counts as access loss.
Access-loss evidence must not precede the root's saved admission position. An old
removal cannot stop a new root after re-invitation; the old root stays stopped.
Parent removal and creator departure remain for activation reconciliation.
`libs/models/test/root-stop-evidence.test.ts` checks exact references, rejected evidence, serial
ordering, lost replies, duplicate-window expiry, old writers and PostgreSQL replay.
The internal routine cleanup caller is described in the server contract.
Root grant/dispatch and retry checks are described below. The child
dispatcher remains separate work. Access-loss and budget-root interruption remain later work.

## Hosted registration — first part of P3-6 PR 4

`registerHosted` derives serverId from silo and commandId. It reuses saveToolCommand
for current admin permission, membership, applied IAM receipts and the two-second
access check. It reads MCP history before that check and conditionally appends
once at expectedSequence 0. Retries compare saved input and the human principal;
the saved event is checked again after store deduplication.
`hostedRegistrationChange` reads only that operation. An absent event is unknown.
Its HTTP caller must check current admin access before calling it.

Dated receipts and the admission GET are implemented below. Recheck commands and
evidence storage remain for part c. Image fetch, scans, deployment and evidence bytes are outside this part.
Fresh-install qualification: NOT RUN.

## Durable budget turn stops (P3-14 PR 4a; Part of #55)

`stop-budget-turns` subscribes to `budget.ceiling_set` and `budget.exhausted`.
The caller supplies the content database separately from the handler job database.
It folds through the source event and requires the conversations checkpoint in that
content database to reach the event position. It reads saved computer admissions with their original payer
and position. Queued human messages use the personal default from before their saved
message position, or the session payer. The provider summary retains default changes
and their positions, so delayed handling and admission choose the same payer. Work
queued before setup uses the first configured default; no configured default still refuses.
`budgetStopId` selects affected work. Each conditional conversation append uses
a deterministic id from silo, stop id, conversation and turn. Conflicts reread;
lost replies retry without a second stop. Existing Stop and terminal reports win.
Waiting approvals use the existing turn-stop invalidation. No computer is required.
Replay updates tables only. Jobs can retry cleanup but cannot reopen stopped work.

Provider status reads only the saved switch-on flag. It does not need call details
from older spending holds.

The provider admission summary now folds spending stops while reading its existing
budget history. First admission checks active stops and stops after the queued message position.
Renewal and model, MCP and memory dispatch use that message position from their existing
conversation summary. Legacy dispatch records with no message retain the computer
admission position. Admission checks again after the computer append, before returning
a pass. A saved stop does not wait for the handler to prevent a send.
History loads precede the short access check. Reader authority streams are unchanged.

Tests use real NATS, PostgreSQL, OpenFGA and a recording model gateway. Bridge
stop-first delivery and reconnect coverage are deferred to PR 4b. Computer grant
removal, status APIs, screens and fresh-install qualification are NOT RUN here.

## Gateway file delivery (P3-4 PR 3a; Part of #45)

`gatewayDelivery` is created once with the child captured by `startGateway.onChildSpawn`.
Its `deliver` operation writes a new 0600 sibling file and renames it over the configuration.
The renderer's digest excludes a control route containing generation, recordDigest,
configDigest and a random reference for this process. A source-address rule admits only
127.0.0.1. The listener still opens on all interfaces; other source addresses receive 403.
`observe` probes with a one-second deadline and compares the exact response. It checks
that the child is alive, this delivery is still active and saved sources remain current.
Only then does it conditionally append `gateway.configuration_observed`. After reading
the saved event, it checks the source positions, latest preparation and live child again
before returning a loaded receipt. A retry probes again and finds the original event
after a lost reply, with the same final checks. An invalidated observation returns null;
its saved event alone does not establish current readiness. Preparation skips observations.
Replay mode writes, probes and appends nothing. Creating a new delivery object requires
another delivery and probe; saved receipts alone cannot acknowledge a restarted child.

The decision stub always allows and supplies the normal request id and dispatch permit.
Recorded outbound names are accept, content-length, content-type, host, mcp-method,
mcp-name, mcp-protocol-version, x-opencrane-mcp-permit and x-request-id.
No caller identity or canary is in the delivered file, recorded traffic or gateway logs.
Malformed input errors are covered by the existing renderer tests.
Remaining: the Ready read, worker wiring, removal of MODEL_MCP_ROUTES
and generation admission. This internal module enables no production call.

Own checks, 14 October 2026, base `808d69c0` plus this branch: PASS — 41 focused
renderer, preparation, reload and delivery tests twice; 419 event security tests once;
136 registry/catalogue types agree. Logs: `/tmp/p3-4-tests-final-{1,2}.log`,
`/tmp/p3-4-tests-1.log`, `/tmp/p3-4-events.log`. Full root suite and fresh-install
journey: NOT RUN. Fixtures use the pinned gateway and disposable NATS, with no paid calls.

## Hosted image admission receipts

`claimHostedImageScan` records one `mcp.image_scan_claimed` before the image worker
prepares bytes. Its conditional append binds the saved silo, server, image digest,
platform and attempt. A saved claim without a result prevents a second scan, even
through another store wrapper or after restart. A lost claim reply also refuses
another scan. Each caller puts a random claimant id in its event. Only a fresh
append with that caller's saved id permits scanning. A duplicate saved reply
does not. `writeHostedAdmission` records one `mcp.image_checked` per installation attempt.
Its caller must supply a private proof issued after the authenticated image walk,
plus a validation function that returns the current clean verdict and the exact
malware receipt being saved. The writer refuses an absent or invented proof,
a different receipt, a non-clean verdict and expired proof. It checks these after
reading history and before its one conditional append. The proof also names the
same silo, server, attempt, image digest and platform. Only the authenticated
image walk adds objects to its private proof set. Its checker cannot add an
object. The proof issuer is not
a package export; the server cannot import it through `@opencrane/models`.
It is absent from the main models export. The private image worker imports only
`@opencrane/models/image-admission-writer`, which exposes this writer. Server code
and server tests do not import it. Other private subpaths remain closed; the
existing dependency check refuses relative imports into private model files.
`hosted-admission-boundary.test.ts` checks public and private package imports.
Append validation refuses any principal other than system/models. The fold keeps
its existing source and principal checks. These are application checks, not separate
NATS credentials; per-process NATS identities remain issue #432.
It binds silo, server, attempt, digest and platform. The event id hashes JSON
[silo, subject, event type, attemptId]. Identical retries recover the original result;
changed retries conflict. Only the models source and system principal count.
`foldHostedAdmission` ignores invalid and later results. Checks last at most 24 hours;
scan databases must also be no older than 24 hours when the result is recorded.
All-pass admission expires at the earliest check expiry or database age limit.
Check requests are implemented below. Evidence storage and readers, scans and
deployment remain separate work.
Fresh-install qualification: NOT RUN.

## Reading a saved turn stop

`turnBudgetStopDetails` reads the existing `turn-budget-stops` summary. It selects
at the human message position, like renewal, or uses the saved chat stop id.
It copies only reasons matching the admitted payer and assistant. Unknown saved
stop ids fail closed. `queuedPayer` is shared with the handler for unstarted work.
The summary also retains call positions to order reservations and unreserved
admissions together. `BudgetState` keeps the optional saved settlement `outcome`,
so a confirmed non-dispatch differs from an ordinary zero-cent charge. Call statuses
use the reservation and its dispatch record; expiry never proves non-dispatch after
admission. Only calls with the requested conversation and turn are returned.

## Per-server gateway receipts (P3-4 PR 3b; Part of #45)

After an exact live observation, `observe` saves `mcp.configuration_observed` on each
member's MCP stream. Its fixed id hashes all receipt fields, including the exact gateway
observation. Each append requires that stream's read position and the global position
from before the checks. This also refuses a newer preparation saved during the receipt
append. A definite conflict retries within the original ten-second receipt deadline
only if the member stream, gateway configuration, live process and leadership are
still current. Every configuration read shares that deadline. Unrelated computer
activity does not prevent the receipt. A lost reply is recovered on the next probe
without another receipt.
A restarted child requires delivery and a new probe. Its receipt replaces the saved
acknowledgement for the same reviewed publication. A publication carried into another
generation also receives a receipt for that generation. Repeated probes add no events.

`gatewayMemberCurrent` compares the current intent and entry digest, and requires the
same publicationRevision as at sourceSequence. Receipts, call admissions and unchanged
checks keep it current. Failed checks pause calls until a fresh unchanged capture.
Withdrawal, changed policy and replacement intents invalidate the member.
The delivery checks the latest preparation again before each receipt and before returning.
The fold retains the latest receipt matching its intent and review. Fresh evidence can
enable publication or release a reviewed drift hold. Publication status is read by
`libs/projections` from the catalogue tables and still requires the exact gateway
observation. Every call also needs the running watch and live gateway acknowledgement.
Fresh-install qualification remains separate work.

Tests use the pinned gateway, disposable NATS and PostgreSQL. The replay CLI compares
rebuilt policy with the live projection; it writes no events or gateway configuration.

## Ordered gateway delivery (P3-4 PR 3c; Part of #45)

Preparation drops carried members whose source policy or publication is no longer
current. Delivery refuses any record except the latest saved current one before
replacing the file. The worker keeps one delivery object and allows no overlapping
ticks. Lost observation or receipt replies recover fixed ids on a later probe.
Leadership is checked before file replacement, probes and receipt appends.
Delivery requires the root PostgreSQL `Db`, not the connection already holding the
budget lock. It takes `gateway-configuration:<silo>`, the same advisory lock as the
preparation handler. It checks currentness after acquiring that lock and again after
the final leadership query. It then queries the actual gateway lock connection with
a one-second deadline. This session stays checked out throughout the callback, so a
successful query confirms the connection holding the lock is still alive. The separate
budget-leader connection cannot supply that proof. The synchronous rename immediately
follows this query and the child check, while preparation still waits. Acquiring the
gateway lock has its own one-second bound. Obsolete delivery leaves the old file untouched.
`prepareGatewayConfiguration` remains the event-only helper; a live caller must hold
this shared lock, as the ops handler does. PostgreSQL stores no publication state.
Regression tests use separate PostgreSQL connections to prove both paths wait on
this key. Delayed leadership queries save a newer generation or reject leadership;
refused delivery preserves the file and appends no receipt. A TCP fixture delays disconnect
notification after terminating the acquired lock backend. Another session acquires the
same lock; delivery must retain both the old bytes and inode and save no receipt.
`pg_terminate_backend(pid)` confirms that a termination signal was sent, not that the
session has ended. The fixture therefore waits with `pg_advisory_lock`, bounded by a
two-second PostgreSQL lock timeout, before resuming delivery. A separate regression
keeps the old session's lock held, checks `pg_locks` for the waiting competitor, then
releases it. This proves the fixture waits for ownership rather than taking one
`pg_try_advisory_lock` sample while the old session may still be shutting down.
[The lock-test receipt](../../docs/process/ci-flakes-9.md) records the failing-first
check, the negative control and every repeated run under load.
Preparation accepts the attempt's signal and deadline. Cancelled reads stop the preparation
callback before it can append. Append receives those same limits and remains awaited
before releasing the lock. The handler and attempt tests use real PostgreSQL to check
waiting, cancellation, release and pool exhaustion.
Render settings come from the startup gateway options. Memory is optional; when
present its route bytes are unchanged. Replay performs no delivery or observation.

The delivery tests also check projection-only Ready/Applying/Disabled/Unknown reads,
receipt mismatches, failure deadlines and replay. Generation admission and final-send checks remain row 4. Fresh-install
qualification is NOT RUN. The approval journey prints SKIP until rows 4, 5 and 14.

## Root checks and trusted model retries (P4-8 PR 5 and PR 5b; Part of #90)

`grantModelCall` in `call-retry.ts` handles both legacy and managed model branches.
It finds the root from the verified conversation and turn, passes it to `reserve`,
saves the decision, then calls `admitDispatch` with the exact body digest and root.
MCP and memory grants pass that same root through `checkBudget` and the saved permit.
The actor checks root identity and permanent Stop after `fresh()` in its serial queue.
It uses the root admission position for spending stops. A stopped root releases an
unadmitted hold through `appendNotDispatched`, which refuses any send or usage evidence.
A changed dispatch root conflicts before any write or release. Older internal callers
may omit the root on a held call; the actor copies it from the saved hold before checking.
The new optional event field keeps older admission records readable.

For rooted models, `retryDigest` hashes JSON `[silo, rootId, computerId, generation,
conversationId, turnId, threadId, bodyDigest]` with SHA-256. `bodyDigest` hashes the
exact request body forwarded by the gateway to the decision service. The pinned
gateway may re-encode JSON for the provider. All identity fields come from verified credentials
and the saved turn. Headers and agent-chosen retry ids cannot select a hold.
The actor checks retry state in its serial queue before applying a new spending bound.
Recovery checks current root and spending stops again before returning the old hold.
Only an open, unadmitted hold with no send, effect or security evidence is reusable.
The amount and complete saved call must match, apart from the new random request id.
A changed tariff, payer or context hash conflicts without appending or releasing.
The helper recovers the original allow decision on `decision-<requestId>`, or saves
it there if missing. Concurrent decision appends recover the same saved event.
Admission grants one send and checks the hold's body hash. A lost admission reply
or an admitted call's timeout never authorises a resend; its full hold remains.

Both legacy and managed model branches use this helper. Non-root calls, provider
checks and egress retain their existing paths. Settlement keeps the original payer
and tariff and accepts late usage once. Roots stay out of `budgetSummary`; refusals
use fixed text. No source-evidence reader, stop caller, route, activation or running-turn
interruption is added. `call-retry.test.ts` uses real NATS, PostgreSQL, OpenFGA,
the pinned gateway and a recording upstream, with barriers for concurrent calls.
The managed retry assertion reports only a refusal stage and a fixed reason. Its
observers retain the original access and actor calls and never print request data.
`call-retry-guards.test.ts` checks each retry digest input, saved-decision field,
changed call binding and unsafe hold state before later admission checks can hide
a missing guard. It also checks spending stops on recovery, Stop after a paused
access check, and provider, effect and security evidence before a zero release.
Refusal response tests require fixed text even when the internal error holds private
values. The memory dispatch tests also stop only the root through allowance exhaustion;
conversation Stop cannot hide that check.

Ordinary chat calls without a root allowance do not reuse reservations. Replaying
an identical request can create another dispatch and charge again. Codex request
and stream retries therefore stay at zero. `chat-retry-cost.test.ts` checks this
with real NATS, PostgreSQL, OpenFGA and the pinned gateway: two identical requests
produce two dispatches, each settled at one cent by the stand-in provider.
Fresh-install qualification and paid calls: NOT RUN.

## Reviewed drift restoration (#48 PR 3c, first part)

Publication preparation accepts a held server only after its exact current catalogue has
been reviewed and its evidence remains fresh. This does not open dispatch. The existing
`gatewayDelivery.observe` checks the current complete generation, live process and digests
before saving `mcp.configuration_observed`; no second acknowledgement path is added.

The shared fold compares the receipt with the current intent, review revision, fragment
digest and source position. Evidence must be valid at both observation and event time.
Only then does it clear `driftHeld` and restore publication. Initial publication activation
uses this same receipt. A failed check clears freshness and advances the approval revision,
but retains an acknowledged publication whose definitions have not changed. A successful
unchanged check restores availability. Gateway membership compares the saved publication
position and complete reviewed entry, so a freshness failure cannot erase that binding.
A real tool or policy change still clears the acknowledgement and needs review and publication.

The watch keeps freshness and drift holds separately. A successful capture does not
invalidate a review merely because drift is held. It clears its local drift hold only
after rereading the restored policy, matching the captured digest and finding a receipt
whose source follows the saved drift. A failed drift append has no such position and
stays held. Restart always starts closed and records failure before recapture.
After the final policy read, the watch checks the previous expiry and counts of local
holds again. Expiry that has not yet invalidated approvals, or any hold raised during
that read, rejects the refresh. The existing failure path saves a failed check before
returning; the watch stays held until a later successful check. A hold raised again
while recovery was already held also rejects the refresh.

`mcp-dispatch.test.ts` uses product review/publication commands, a real gateway witness,
NATS, PostgreSQL, OpenFGA and a recording upstream. Restoration sends once; pending,
stale, withdrawn and failed attempts send zero requests. The replay CLI compares the
live catalogue with its rebuild without sending or appending events. Pre-drift approvals
stay cancelled. Receipt schema and fold checks also cover foreign and malformed receipts.

The later reload section covers cancellation and unchanged-other-server approval retention.
Scope is PARTIAL: hosted per-start capture, zero-TTL per-call capture and credentialed
discovery are not implemented here. Fresh-install qualification is NOT RUN. The access-check code
and its two named regression files are unchanged.

## Original ceiling lookup (P4-26 PR 1; Part of #108)

`budgetChange` replays the existing budget stream with a ten-second history deadline.
It selects the exact `budget.ceiling_set` command and derives its saved stop from the
shared budget fold. There is no SQL command ledger. Current access controls the
receipt fields; only the active original `setBy` caller can use the minimal receipt.

`BudgetActor.configure` loads previous-command history before `configureBudget`
starts its write check. Membership history has its own ten-second deadline too.
A saved retry compares event type, stream, silo and the complete ceiling payload,
including `setBy`, before returning the original receipt. The expected revision is
not part of the saved payload. Budget reservation churn still conflicts; the existing
managed switch-on revision rule is unchanged. Each new change appends once.
`test/actor.test.ts` covers original receipts after restart, writer replacement and NATS duplicate expiry,
changed callers/payloads and unchanged event positions on retries.

## Loaded memory before dispatch (P4-15 PR 2d; Part of #97)

`prepareLoadedMemory` uses the shared `memory-context-fold` on the turn's saved evidence.
It checks the saved identity and reads each loaded scope before the short access check.
The first confirm checks requester and assistant scope/grant access with the helpers
used by `memoryRights`. Later confirms retain that authority snapshot and its deadline,
checking saved grant changes without repeating IAM reads. Each confirm reads only scope
rows after its checked position, confirms access, then reads scope changes again.
If new rows arrived during access checking, it repeats both checks under the original
two-second deadline. It refuses with `memory_context_unavailable` if they cannot settle
before that deadline. After the final scope read it confirms access again, even when
no scope position changed. This catches revocations saved during that read without
adding scope or conversation streams to the authority fence or extending the deadline.
It then checks every revision and dependency at the current time.

Each stream has its own boundary for a released pass: its last exact position read.
Memory scope positions are read before the final small access check. A correction or
forget visible at that scope read refuses this renewal. If it is saved later, even
while the final access read is still running, this renewal may release a pass. The
next renewal or decision confirmation must refuse with `memory_context_unavailable`.
No extra reads chase later memory changes. The access check still uses only the
small access streams and keeps its original two-second deadline.
Bridge tests save both correction and forget during the final access read, allow
that renewal, then require the next repeated `agent.turn_started` to return the fixed
refusal with no token or context. Both changes visible at the last scope-position
read refuse the current renewal too.

`memoryReferences` has an explicit `event-only` mode for processes without revision keys.
Server reads and writes retain their custody checks. No scope or conversation stream is
added to the authority fence. A turn with no loaded references reads no scope stream.

The confirm also runs inside budget dispatch admission and MCP send admission. Saved
memory additions invalidate older pending passes. Refusals use `memory_context_unavailable`
without memory details. This check writes no context evidence and stops no process.
Cold replay reconstructs references only; it cannot recover a pending dispatch pass.
`test/memory-dispatch.test.ts` in apps/server uses recording model/tool endpoints and a
real memory backend. Barriers cover forgetting during the member read and just after
access returns, at model admission, tool budget admission and the later MCP send check.
They assert no upstream send, no held money and no new send admission. The later MCP
check runs after its separate budget permission already exists. Tests also cover a
backwards scope position, incomplete history, expiry advancing during confirmation,
and repeated unrelated changes reaching the original deadline.
The older isolated-thread helper keeps its deployment checks. Personal chats use the
ordinary member-owned thread and the existing loaded-fact checks.

The server also uses `prepareLoadedMemory` at turn-pass renewal, before signing and
before returning the token. Both confirmations retain one authority snapshot and
reject new loaded evidence during signing. A caller without an IAM binding can check
a turn without references; loaded references always require the binding.

Remaining row 2 work: correction target proofs and agent correct/forget contracts.
Output release and process interruption remain row 3. Initial injection and native
forwarding remain later rows. Fresh-install qualification and real model calls: NOT RUN.

## Hosted publisher verification — P3-6 PR 5, first part

`hosted-verification.ts` is private and is called by the hosted image worker.
It has no event writer.
It accepts an operator trust snapshot separately from the image request. Trust names
one exact repository, a positive version, a PEM public key and a revocation flag.
The signature reader supplies a detached Cosign simple-signing payload and signature.
Cosign verifies that payload with the operator key; the verifier then checks its exact
subject digest, repository and signature type before reading the manifest.
Only a single OCI manifest for linux/amd64 or linux/arm64 is supported. OCI indexes,
foreign layers and other formats fail. Configuration and every layer must match their
size and SHA-256 digest. Candidate bytes are never executed or extracted.

The reader receives repository, resource and AbortSignal. It must limit bytes while
receiving them; this module also checks returned sizes, copies bytes and imposes a
one-second read deadline even if cancellation is ignored. The ops worker now reads
an operator-owned local bundle. It does not fetch candidate bytes from a registry.
Reviewed HTTPS destinations, address pinning, credentials and bounded streaming
remain prerequisites for connecting a real registry.
Limits are deliberately smaller than the design's eventual scan job: 64 KiB signature,
1 MiB manifest/configuration, 32 MiB per layer, 64 layers and 128 MiB total.
The subprocess has a ten-second deadline and 64 KiB output limit. Its temporary files
are private, its environment excludes inherited credentials, and its output is discarded.
The verifier copies the configured Cosign binary into that private directory, checks
its pinned SHA-256 and runs only the checked copy. A success string from a replacement
program is unavailable, even if that program exits successfully.
`SIGSTORE_REKOR_PUBLIC_KEY` names the local operator key file. In Cosign 2.6.1 this
prevents the automatic TUF metadata download, including with an empty HOME.
`--offline` and `--insecure-ignore-tlog` disable transparency-log lookups; `--key`
still verifies the signature. No public trust service is needed.
Only complete, recognised signature rejection messages from an exit-1 process return
`signature_refused`. File errors and unknown errors return `verifier_unavailable`.
Subprocess output is inspected for that distinction but never returned or logged.

Evidence contains only image/platform, trust version, public-key fingerprint and trust
hash. `currentHostedVerification` must receive current operator trust before evidence
is used; replacement, revocation, changed scope or a changed image invalidates it.
The verifier also repeats that check after reading bytes. Neither result is admission.
No event/API fields changed. Signature and licence passes with pending vulnerability
and malware checks still fail the existing result schema; Continue remains disabled.

Tests fetch checksum-pinned Cosign 2.6.1 into `.tools` using `scripts/fetch-cosign.sh`.
[Cosign's licence](https://github.com/sigstore/cosign/blob/v2.6.1/LICENSE) is Apache-2.0.
This is test tooling only: no binary, dependency or bundled component is added to any
runtime image. The exact runtime binary and its bundled notices still need review
before deployment. Fixtures sign in memory with ephemeral keys; no private key is saved.
The fake registry tests real Cosign verification, both architectures, refusals, byte
limits, outages, trust replacement and pending admission. They make no model calls.
The offline regression uses `strace` to block socket creation and record network calls
across every Cosign thread. It requires a valid signature to pass without any IPv4 or
IPv6 socket attempts. Install `strace` before running this test; CI installs it too.
It is test tooling only, licensed under LGPL-2.1-or-later, with no runtime image change.
The forged-success regression uses an executable that prints a success string. The
pin check refuses it before execution. A missing binary is unavailable, while a
wrong signing key is a real signature failure. The Grype adapter also has a local
subprocess test that exceeds its output limit; it remains unavailable without saving
that output.

The private licence checker below adds Syft and image-specific notice review.
Private evidence storage and worker wiring remain later work. Malware,
vulnerability checks and deployment remain later rows. Fresh-install qualification:
NOT RUN. No computer-image licence exceptions were copied.

## Acknowledged generation admission (P3-4 PR 4a; Part of #45)

`gatewayDelivery.acknowledged()` synchronously returns the generation, recordDigest,
members and gateway stream position last confirmed by `observe()`. It returns null
during replacement, before observation, after child exit or close, and during replay.
The configuration worker exposes the same read. A newer saved request invalidates
admission through one exact `gateway-config-<silo>` position read, without history reads.

For an intent-backed publication, `mcpPolicy` checks all five generated constants,
URL ids, current member, intent and folded receipt using the existing MCP history.
An unchanged carried member retains its original receipt. Legacy publication still
requires its published flag and refuses any generated constant. Approval bindings
keep their reviewed revision; the gateway generation belongs only to the dispatch permit.
The permit rechecks the acknowledgement and exact position at admission and before send.
Backend `route.generation` and `revisionHeader` retain their separate instance contract.

Tests use real NATS, PostgreSQL and the pinned gateway with the recording fixture upstream.
They cover carried generations, stale/spoofed/missing/repeated constants, rejected reloads,
withdrawal, changes during admission, consumed permits and a restarted decision service.
Restoration checks refuse the unsupported conversations `--verify` command, then run
its supported offline rebuild and audit verification without new events or upstream calls.
Conversations verification remains unsupported by the existing CLI. Existing authority tests remain unchanged.

Part b adds `tool.dispatch_started` after `mcp.dispatch_admitted` for intent-backed
publications only. Its fixed id is `<requestId>:tool-dispatch-started` on
`decision-<requestId>`. One conditional append requires the decision to remain the
latest event. An earlier outcome or any failed or uncertain save refuses the call.
The permit is spent in memory before any await and cannot be retried or restored on restart.
Before saving the start, dispatch checks the gateway position, the exact MCP admission
position and then the gateway position again. This catches a newer saved generation
while the MCP read waits, even when it carries the server unchanged. Such a refusal saves
no start. After saving, dispatch rechecks access and repeats these position checks.
A changed position refuses, including another intervening admission. Local
acknowledgement, route and deadline checks follow the last await, immediately before send.
The last exact gateway-position read is the ordering boundary. A newer generation visible
at that read refuses the call. A generation saved after that read is not live yet: the
gateway still runs the acknowledged generation. A call that passed every check may send
once on that acknowledged generation. No extra read or lock extends this boundary.
A refusal after a confirmed start saves `tool.dispatch_recorded` on the same decision
stream with `outcome: not_dispatched` and `evidence: dispatch_refused`, before replying.
The existing outcome writer keeps any already saved outcome and uses one conditional
append. A failed outcome save still refuses the call; it never restores the spent permit.
A lost or throwing start-save reply also refuses the call. The outcome writer closes
that start only if the saved history ends with its exact event id and type. An absent
start or unavailable history cannot be treated as a confirmed save.
`tool.dispatch_recorded` remains the last outcome row for approval retry verification.
The new evidence value does not enable an approval retry; existing retry checks still
require `connection_refused`. Reusing the original permit always refuses.

Tests hold the saved start reply while asserting zero upstream requests, lose that reply,
withdraw publication or revoke access immediately after saving, and repeat a permit both
in sequence and concurrently. They verify the saved gateway fields and later outcome order.
Barriers save a carried generation during the MCP read both before and after the start.
Both send nothing; the earlier refusal also saves no start, and the later one saves a
not-sent outcome. A barrier on the final gateway read verifies that a save visible to
that read refuses with zero upstream requests, while a later save sends exactly once
on the acknowledged generation. Both cases refuse a retry of the same permit.
Other checks cover a real
competing outcome before the decision read or conditional append, expiry during the last
MCP read, and each generated constant on a legacy publication.
Row 5 still supplies the guarded destination; production routes remain empty. Fresh-install journey: SKIP.

## Saved reload approval cancellation (Part of #48)

Every new `mcp.server_published` intent advances that server's `policyRevision` at
its conditional append. The existing approval reader then cancels waiting and unused
approvals, including ones first read after successful restoration. Consumed approvals
keep their saved outcome. Command retries recover the original intent without another
append. The existing gateway preparation assigns the generation; no second route or
integration-specific handling is added.

`publicationRevision` records this invalidation position separately from `reviewRevision`,
which still identifies the exact reviewed tools. Preparation and receipts accept that
review only while no later policy change invalidates it. A replacement of a callable
publication raises the saved drift hold. The watch keeps its local hold until the existing
live acknowledgement restores the exact current publication. A failed or obsolete delivery
cannot undo the invalidation. A new generation carrying another server's unchanged member
writes no intent on that server and preserves its revision and approvals.

Tests use the recording upstream and real gateway delivery. They cover waiting, approved,
unread and consumed approvals, unchanged carried entries for Odoo and memory reloads,
restart, replay, and publication during the final awaited watch read. Tool descriptions
remain inside catalogue evidence; refusal replies and approval records contain no description.
Initial publication activation and in-process route replacement remain separate work under #45. Fresh-install qualification: NOT RUN.

## Bounded connection maintenance (P3-8 PR 3d, Part of #49)

`reconcileConnectionPage(store, db, custody, silo, continuation?)` is a private live-maintenance
entry point. Each call lists at most 25 Secrets in the configured custody namespace,
using the managed-by label. It reads at most 1 MiB and accepts a continuation of at most
4,096 characters. The caller supplies the configured worker silo. Candidates for any
other silo count as examined but not deleted. They stay in custody without acquiring a
profile lock, reading history, recovering a journal, appending an event or deleting a copy.
Only matching candidates pass through `reconcileConnectionStage`.
The result contains counts and a private continuation, never credential material.
Callers retain that continuation between pages and start a new pass after the last page.
Malformed objects or stage annotations stay in storage and are excluded from the
examined count. Healthy neighbours are still checked and the continuation is preserved.
An unknown page result must be retried with the same continuation. An expired Kubernetes
continuation requires a new pass; duplicate checks are harmless. `scanConnections` calls
this entry point during live maintenance. Commands, HTTP routes and replay never call it.

New stages carry their complete stage details in a private Secret annotation. The
existing HMAC check verifies these details before using them to find the profile.
The list response cannot establish the original UID or resourceVersion. Under the
profile lock, the reconciler reads history and checks the original activation through
`foldConnection`. Only a matching saved stage can supply its recorded exact identity
when journal files are missing. Exclusive journal writes preserve existing records;
corrupt or conflicting records are not replaced. Unknown unsaved stages without their
original identity remain stored. A later confirmed activation can provide that evidence.
Older Secrets without the annotation remain stored and need a trusted stage supplied
to the existing individual reconciler. This change does not migrate those Secrets.

Tests use real NATS, PostgreSQL locks and synthetic HTTP custody. They cover restart,
late activation, missing and corrupt records, revoke and rotation, changed UID/version,
store/list/read/lock failure, non-personal candidates, duplicate scans, bounded pages
while earlier pages are deleted, response limits and replay without external work.
Automatic reactions and scanning use this reconciler. Active credential injection
coordination remains outstanding. Credentialed routes remain closed. Live Kubernetes/provider
and fresh-install qualification: NOT RUN. No dependency, event field or API field was added.

## Saved approval dates and cancellation reasons

The [approval API](../../docs/api/approvals.md) defines the optional UTC fields,
first-use retention and dated permit list. Dates come from approval event envelopes,
not read tables or the read clock. The read fold converts saved offset dates to UTC
before returning them to the browser. `approval.cancelled` has its own strict schema
with an optional `cancelReason`; old events still parse without one. Expiry uses
`approval.expired` and has no cancellation reason. Reads preserve unknown outcomes.

`apps/server/test/approvals.test.ts` checks restart, audit rebuild, delayed reads,
offset dates, recorded causes, old cancellations, retry history and identical hidden-id
refusals. `test/approval-cancellation.test.ts` checks unrelated grant changes and
matching requester and assistant revocations.
The reader recognises direct requester/assistant tool-grant revocations only.
Other access refusals do not invent cancellation evidence. A missing turn and
clock-only catalogue expiry still cancel without a reason. UI, native consent,
retry delivery and fresh-install qualification remain outside this change.

## Hosted image check requests

`@opencrane/models` exports the existing signature,
licence and vulnerability check functions for the private ops image worker.

`readHostedImageScanAttempt` reads the current `mcp` stream through the existing
admission fold. It returns the exact silo, server, attempt, platform and image
digest only while that attempt is checking and has no saved result. It does not
call the scanner, write an event or turn a partial scan into admission. The
private image walk consumes this value separately from supplied image bytes.
The private worker has a checked event adapter. A production scheduler, image
source and independent signature, vulnerability and licence check composition
remain disconnected.

`requestHostedCheck` reuses saveToolCommand for current admin access and one conditional
append. The helper reuses already-read history and supplies an access check to the
event store for each publish attempt. Request data binds the registration position,
expected stream position,
digest, platform and next attempt. Recovery compares the saved event and actor too.
The admission fold accepts ordered human requests only after failed or expired checks.
Unavailable evidence takes precedence over failure. A replaced registration is refused.
The private result writer keeps its models identity checks and accepts only the current
attempt. The first matching result per attempt is retained; replay starts no work.
Evidence storage, leases and evidence GET remain for P3-6 PR 4d.

## Private egress admission (Part of #61)

`startDecision` accepts an optional `EgressRelayRegistry` for `/authorize/egress`.
The handler lives in `egress-admission.ts`. The `/egress/capability` route
checks both computer and turn passes before signing one destination and a web-fetch
operation digest. Pass issuance does not authorise a send; CONNECT performs admission.
`readEgressDomains` reads only the latest event on `egress-policy-<silo>`.
An absent or empty list allows every public domain. A non-empty list permits exact
normalised domain names only, on any HTTPS port. Old person and assistant destination
grants no longer decide admission. The saved list position is signed with the pass;
a changed list invalidates that pass. `domain_not_allowed` and `domain_setting_changed`
are explicit refusals. A redirect needs another capability and CONNECT decision. It reads turn facts within ten seconds,
then checks membership, assistant activity, IAM receipts and the organisation’s
domain-setting stream within two seconds. Team-owned assistants also check their
small team stream. Conversation and computer activity use summaries and later rows,
never whole histories inside the short check. The domain-setting position must match the pass.
Command passes for active Memory-free chat turns and personal Memory-on chat turns
are admitted. Both pass issuance and CONNECT check the saved turn settings and
assistant kind. The personal Memory exception requires no sharing class or shared
spending root. Other Memory-on turns and desktop passes stay refused.
One conditional `decision.recorded` precedes the serialised zero-cost dispatch check
and relay registration. The saved decision and dispatch prevent pass reuse after
restart. Audit uncertainty refuses connection. Replay registers no listener.

After the dispatch append succeeds, the handler checks current authority once more,
using what remains of the original two seconds. This checks the small member and
assistant streams, any relevant team stream, the organisation domain-setting
stream, new turn activity and the turn, grant and optional lease expiry. It never
rereads a whole conversation. A changed authority, expired pass or missed deadline
returns the fixed `egress_refused` response without registering a relay. The existing
`egress.observed` error outcome closes the saved zero-cost dispatch. It has no relay
fields because no listener was registered. A failed outcome save still refuses access.
After registration, periodic checks use the same admission rules. The relay also
keeps its original expiry; it never renews a permit.

The budget actor also repeats the access callback before each publish attempt.
If destination access, turn activity, the original deadline or expiry changes during
a failed publish, admission refuses before a second publish. The tests fail the
first publish without saving it, so those refusals have no saved dispatch or dispatch
error outcome. A transient failure with valid access still retries and saves one
dispatch. Tests cover changes both before that retry and after it succeeds, keeping
the later registration and error-outcome checks.

Tests use real NATS, PostgreSQL, OpenFGA and the pinned gateway with a recording
upstream. The initial failing test is in commit `98ba6b80`.
Authorised receipt reads, crash recovery and wider native qualification remain deferred.
The personal Memory web journey passed on a fresh package, as linked above.
CONNECT is enabled for supervised web requests; general command-worker networking stays off.

## Automatic connection cleanup

`connectionCleanupHandler` subscribes to saved owner revocations and bearer rotations.
It verifies the exact trigger against profile history and sends each superseded saved
activation to `reconcileConnectionStage`. It never calls the provider or releases material.
A confirmed activation occupies its append position, so its superseded material can be
removed before its original deadline. Unconfirmed stages still require the existing
expiry and conflicting-append proof. An absent saved generation makes duplicate delivery harmless.

The handler receives the root PostgreSQL `Db`, not the queue transaction. Cleanup holds
`withConnectionStage` from its fresh history read through recovery and exact deletion.
A future broker must hold this same silo/member/server/profile lock across its current
access and generation checks, custody read and injection. It must deny use if any check,
read or lock fails. Merely checking the lock and releasing it before injection is unsafe.
No broker or injection path exists in this change. Both personal dispatch gates stay closed.

Retained material causes a fixed error and the existing queue retries. Exhaustion leaves
material and the failed job intact. The automatic scan can retry removal independently;
it leaves the failed job intact for operator inspection.
Live Kubernetes, fresh-install and provider qualification: NOT RUN.

## Spending choices at save (P4-26 PR 3, first part; Part of #108)

`configureBudget` calls `budget-scope.ts` for each new command. It loads the chosen
team or shared assistant, its owning team and computer, or the newly chosen default
payer. The shared `readBudgetResource` reader supplies both saving and choice pages.
It keeps creation details, current activity and permanent retirement facts in incremental
stream summaries. Each of the three kinds keeps at most 64 streams and 2 MiB, including
variable-length names and ids. It checks silo, subject, resource ids and restored positions.
Cold reads share a ten-second deadline before the two-second write access check. Unknown or foreign groups and personal, inactive or retired
assistants refuse. No replacement payer or assistant is selected.

The access check watches those exact subjects and compares their loaded positions
before checking current Owner/Admin membership and OpenFGA. It keeps that same
check for the actor's switch-on retry. Saved commands still check current caller
access, but skip scope validation and return their original receipt. Changed scope,
scope id or default payer with the same command id conflicts. Checks add no events.

`test/budget-scope.test.ts` uses real NATS, PostgreSQL and OpenFGA. Barriers cover
deactivation, retirement and demotion after loading and during access checking.
It checks refusal positions, exact retries, no substitution and identical replay.
The existing server budget tests now use real groups and a shared assistant.

The scope-choices GET uses the same eligibility reader. Personal choices remain unavailable.
Fresh-install qualification: NOT RUN. No dependency or event type was added.

Spending saves also read saved budget history within the separate ten-second limit.
Only a current saved default of exactly `installation-default` can be reused without
a team stream, both when selecting the global default and when setting its
`paying_group` ceiling. Startup and `migrateBudgetDefault` already record that payer.
Both paths read budget history before the two-second write access check. The expected
budget position still prevents a save if that history changes before the append.
Every other default, including an unknown id already saved in older history, needs
a real team in this silo. It creates no team and never changes the payer without
the admin choosing it.

Choice refusals return HTTP 422 with exactly
`{"status":"refused","reason":"spending_choice_unavailable"}`.
Caller membership and OpenFGA permissions are checked before this reply. Lost
Owner/Admin access still returns 403. The reply mapping lives in `budget-scope.ts`;
`decision.ts` only forwards its status and fixed body.

## Hosted image licence checks — P3-6 PR 5b, Part of #47

`hosted-licences.ts` remains private, with no production caller, event writer or deployment.
It retains copies of registry bytes, passes those copies through `verifyHostedImage`, and
stages them as an OCI directory only after verification passes. It never fetches them again.
Syft 1.54.0 scans that local directory with `all-layers`; no candidate process runs.
The checker reads Syft into a private directory, checks that copy's SHA-256 digest and
runs the copy. Changing the configured path after the read cannot change what runs.
The scanner binary and SPDX 3.28 data use the existing computer build's checksum pins.
The test downloader adds neither to a runtime image. Syft's [Apache-2.0 licence](https://github.com/anchore/syft/blob/v1.54.0/LICENSE)
allows this tooling use; runtime packaging and its bundled dependency review remain unqualified.

The operator supplies a separate JSON review file, never an installer or image declaration.
Its `imageDigest` binds the exact manifest. `inventory` maps each compressed layer digest to
all regular file paths and hashes, including files later deleted. `packages` names every
expected `type:name@version`; scanner omissions or extra packages fail. Reviewers must include
unrecognised binaries in `evidence.artifacts`. `noticeHashes` pins all collected metadata and
notice files. `applications`, `texts`, `aliases`, `debianLabels` and `evidence.apt` use the
existing computer licence policy's formats, with no computer review entries imported.
The operator must verify apt evidence against signed Debian archive indexes; image-supplied
apt claims do not establish trust. `osLayers` explicitly lists the reviewed OS layer digests.
Every Debian package location must belong to those layers, with exact archive identity and
main-component evidence. Application packages still require OSI licences in those layers.
Bundled free notices require their own component, source, licence and reason.

The Python checker imports `apps/computer/check-licences.py` for the shared policy and reads
archive members without extracting them. It checks expanded layer hashes before scanning.
Current limits: the verifier's 128 MiB fetched bytes, 512 MiB expanded bytes across all layers,
50,000 entries and 16 MiB per regular file. Links, special files, zstd layers, duplicate paths
within a layer and differing notices at the same path across layers refuse this initial gate.
Later bounded extraction work can extend that supported set. Each subprocess has a 60-second
deadline and 16 MiB output limit. Temporary data is private and removed after the attempt.
No inherited credentials enter the scanner environment. Results contain only fixed codes,
image/trust evidence, SBOM and review digests. Trust is checked again after scanning.
Raw SBOM retention in authorised evidence storage remains later work.

Tests use generated signed OCI bytes, a fake registry, real Cosign and real pinned Syft.
They cover complete application/OS reviews, missing or changed notices, unknown and forbidden
licences, incomplete inventories, OS misclassification, scanner/registry outages and
replacement of the configured Syft path after its bytes are read.
Existing verifier tests retain both architectures, wrong signer, substitution and hash checks;
the admission schema still refuses signature/licence passes with the other checks pending.
Fresh-install qualification, production scanning, malware/vulnerability checks and startup:
NOT RUN. No browser, authority, event or API contract is changed.

## Hosted image vulnerability checks

`hosted-vulnerabilities.ts` remains private. `inspectHostedVulnerabilities` reuses the
signature verifier and licence check. It receives the exact Syft SBOM made from the
verified OCI bytes before that check removes its scratch directory. The SBOM's source
must name the same manifest, Linux platform and layer digests. Every package must have
a unique id and a location in those layers. The licence checker has already compared
the SBOM with the operator's complete file and package review. The combined check
refuses a review with extra `evidence.artifacts`, because those packages are absent
from the SBOM Grype scans. The licence-only check can still review them. Neither the
installer nor the publisher supplies vulnerability policy.

The adapter requires Grype 0.121.0 Linux amd64 binary SHA-256
`bd511334178bc3002eb9eb58880f89e01e35f7fed7cfbe671171127a8afa3596`.
`scripts/fetch-hosted-grype.sh` verifies the upstream archive SHA-256
`64e07133d3486115de647a66581461dccf5c732748a0a3119077395565f15519`
and the extracted binary. The archive's top-level `LICENSE` is Apache-2.0.
The binary is test tooling only. Its bundled notices and any real database archive
must receive a separate licence review before either enters a runtime image.

The operator supplies an independently approved SHA-256 for one database archive.
The adapter verifies its bytes before a private `grype db import`, then reads
`grype db status -o json`. It uses the database's actual `built` date, never the
archive's packaging or file time. The database must be valid and less than 24 hours
old. The scan runs with automatic database and application updates disabled, a private
config and cache, no inherited credentials, and `sbom:<private path> -o json`.
The exact SBOM is at most 16 MiB; the database archive is at most 512 MiB. Each
subprocess has a 60-second limit and 16 MiB output cap; the full attempt allows
three minutes. Grype 0.121.0 [keeps the Syft image source](https://github.com/anchore/grype/blob/v0.121.0/grype/pkg/syft_sbom_provider.go)
and [reports an image object as its target](https://github.com/anchore/grype/blob/v0.121.0/grype/presenter/models/source.go).
The report must name the checked image manifest, platform, layer digests, binary version
and database build. The adapter copies input and settings before scanning and refuses
changes to the caller's values before returning. Missing, duplicated or malformed
output, ignored findings,
package alerts, unknown severity and High/Critical all refuse. The result carries
only digests, counts, dates and a receipt matching the existing vulnerability check
shape. Raw SBOM and report bytes stay in private scratch and are removed.

The tests use a controlled clock, a pinned real Grype binary and local database and
process fixtures. They do not scan against a real database or qualify a deployed
scanner. No event writer, production caller, admission or start path uses this
adapter. Replay continues to fold saved metadata only; it never invokes Grype.

## Published remote HTTPS calls (Part of #45)

`remote-https.ts` owns DNS checks and the pinned HTTPS exchange shared with discovery.
Only discovery maps HTTP 401 and 403 to `discovery_sign_in` and `discovery_denied`
respectively. Other calls keep their existing refusal reasons.
Explicit operator and memory routes retain their existing contract. With no operator
route, a published remote server in account mode `none` uses only its saved locator.
Its reviewed `discoverResult` must declare
`capabilities.experimental["io.opencrane/expectedRevision"]`; otherwise it refuses
before DNS. This declaration promises atomic refusal of a mismatched
`x-opencrane-mcp-revision` before running a tool. Unsupported servers stay unavailable.
Remote calls require both dated saved evidence and the running catalogue watch at
admission and immediately before sending. A hold raised after a permit or saved start
refuses the send without opening an upstream connection. Authenticated adapter outcomes
and unknown-result handling remain unchanged. The watch reconciles a bounded list of
server ids; removal aborts active capture and retains any unresolved local drift hold.
Each capture compares the latest remote revision declaration with the saved one before
renewing dates. A withdrawn or changed declaration saves the latest discovery as a changed
catalogue, even with identical tool hashes. The hold starts before saving that event.
`mcpCatalogueWatch` accepts an optional `timeoutMs`. It defaults to 30000 ms,
as before, and bounds both the abort timer and event-store read deadline. It must
be a positive integer no larger than 2147483647. Production callers omit it; the
stalled-capture dispatch tests pass 500 ms. Failed-check saving keeps its separate
two-second deadline. Approval invalidation, retry delays and expiry rules are unchanged.

Short positive TTLs are checked after one quarter of their lifetime. Longer TTLs keep the
30-second refresh margin and the inventory's 300000 ms cap. Zero TTL remains refused.

DNS takes at most one second and no longer than the remaining permit/access lifetime,
before admission or start saving. Every answer must be public. TLS uses the checked
address, saved hostname, certificate verification and no shared agent. The existing
last gateway-position read still determines send ordering. Bytes are unchanged.
Only Host, Content-Type, Accept, Content-Length, MCP version/method/name and the reviewed
schema digest leave the process. Replies must be HTTP 200 JSON, at most 1 MiB and without
an MCP session; only Content-Type is forwarded. Errors return fixed 502/504 responses.
The whole HTTPS exchange has a 30-second deadline and never retries or follows redirects.
Remote starts carry `adapter: remote_https`. Only the consumed permit's private callback
can save `adapter_response_received`, `adapter_transport_uncertain` or
`adapter_dispatch_refused`. The last requires a confirmed start and a refusal before
opening a connection. It allows the requester to record `approval.retry_requested`
once; the next successful call cannot reuse that proof. No money is held for these
zero-cost calls. The recorder checks
the silo, decision id, start id, connection, generation, record digest and review revision
against saved history. It uses the existing outcome id and conditional append, then reads
back a lost save reply. It never repeats the remote call. No public observation route exists.
Generic gateway evidence cannot settle a marked remote start, even when it arrives first.
Operator and memory observations keep their existing behaviour.

A complete UTF-8 JSON-RPC response with the matching id and a result or error object proves
`responded`, not tool success. Duplicate keys and malformed replies remain unknown, as do
resets, redirects, timeouts and TLS failures. The callback must confirm its evidence before
returning a checked reply; an unconfirmed save returns an empty 503. Request/reply bytes,
credentials and addresses never enter this evidence. Missing observations after a crash
remain unknown; replay never sends. A lost start reply also stays unknown. Crash
reconciliation remains separate work. Fresh-install qualification: NOT RUN.

`mcp-dispatch.test.ts` uses the recording TLS server, real gateway, NATS and PostgreSQL.
It checks exact bindings, lost saves, store outages, changed history, forged external
observations, earlier/later gateway evidence and restart without another send.
Direct recorder tests seed a saved start without sending a request. They check that
identical callbacks add nothing, foreign silos are refused, a later response cannot
confirm a saved unknown outcome, and conflicting saved evidence is refused after a
lost save reply. Each checks unchanged history and no upstream request. Removing
each corresponding guard makes its test fail.

## Native request cost and dispatch (P4-11 PR 2g; Part of #93)

`reserveNativeCall` takes the raw body instead of caller cents. It uses the strict
request schema shared with `decision.ts`, requires the turn model within the saved
scopes and asks the actor for one send permission.
Invalid JSON, extra fields, another model, n other than 1 and output bounds outside
16–2,000 refuse before any budget event. The schema's behaviour is unchanged.

The actor's internal reservation recovery and dispatch methods accept the checked
root turn separately from the child's turn. Native checks require `fresh()` before
checking capacity. Dispatch checks Stop and exhaustion on that root, saves one
admission and preserves the ID after a lost reply. Unsent calls use
`appendNotDispatched` to settle at zero. No new event or wire field is added.

Tests use disposable NATS, PostgreSQL and OpenFGA. They cover usage reports, strict
body refusal, one dispatch including lost replies, Stop, concurrent replies,
queued revocation without stopping the root, mandatory fresh access, allowance
preload before the short access check and another writer's Stop during confirmation.
The route test withholds a valid body until the disabled response arrives.

`reserveNativeCall` now uses `grantModelCall` with the checked root id and root
turn/thread. The child keeps its own turn/thread on the hold. Its internal caller
supplies a verified, silo-unique call id and the existing decision-saving callback.
No production route calls it; authenticated bridge delivery of call identity remains row 3.

Native `retryDigest` hashes JSON `[silo, "native", callId]`. It deliberately excludes
the body and binding: changing them under the same call id must find the same call
and refuse a duplicate send. The actor compares the exact body digest,
complete call binding, including delegation, generation, model,
tariff and payer. A retry uses the original reservation and request ids and recovers
the exact saved allow decision. Unknown reads leave the attempt pending. Ordinary call retry
identity is unchanged. Native holds save `accessExpiresAt` in Unix milliseconds,
converted from the remaining original access deadline before reservation. Replay keeps
that date. Recovery checks it before decision saving and before and after each access
refresh in the actor queue. Expiry before recovery adds no decision or budget event;
expiry during dispatch releases only proven-unsent work at zero. Older native holds
without the date refuse recovery. Ordinary call recovery is unchanged.

The existing PostgreSQL `budget-leader:<silo>` session lock elects the single writer.
Tests use that lock during writer reload, separate NATS clients and barriers to race
two retries. They assert one hold, one decision and at most one dispatch admission.
They also cover lost committed reserve, decision and dispatch replies; changed
bindings without replacement or release; Stop and deadline expiry after reservation;
and production refusal with no body read or hold. Previously admitted or unknown
work remains held. No event type or browser/header identity is added.

Native token minting, both `multi_agent=false` settings and the refusal before body
reading remain unchanged. Row 3 owns enablement. Fresh-install qualification: NOT RUN.

Regression checks also remove six guards one at a time: queued access refresh,
allowance preload and renewal, root-turn forwarding at dispatch and retry, and
single admission after a lost reply. Each removal fails its targeted test at the
expected assertion. The guards are restored for the passing runs.

## Relay startup and revocation checks (Part of #61)

`startEgress` creates `MODEL_STATE_DIR/egress` with mode 0700 and refuses an existing
non-directory or wider permissions with `egress_directory_refused`. Each retained
close record is checked against its silo-derived filename and existing receipt checks,
then retried once and kept for normal running retries when pending. Invalid files stay in place and produce only `egress_receipt_refused`.
Registration prepares one receipt before listening. Refused confirmation removes that
prepared receipt and reports the refusal, so no empty receipt remains for retries.
Closing captures the record through that receipt. Shutdown closes all relays as unavailable and waits up to two seconds
for receipt saves. Restart scans evidence only; it never registers a relay.

Each relay checks every 500 ms, with no overlapping check. It retains its admitted
claims and the histories and positions of the exact member, assistant and team streams.
The organisation domain setting is read from its latest event, without replaying its history. Later checks read their heads and new events only. They reuse
admission checks under a fresh two-second authority fence. Turn and generation changes
use the original `approvalActivity.confirm` tails; conversation history is never reloaded.
Saved spending stops use `requireBudget` on the actor state, without a reservation.
Harmless settings changes and unrelated assistants' stops leave the relay open.
Team membership receipts are required only for the requester. Another member's pending
addition or removal leaves the relay open. Team-wide events still require their receipts.
All egress receipt checks use `auth.checkApplied` to retain the OpenFGA status.
An unavailable result closes the relay as unavailable; an answered missing receipt
closes it as revoked. Other callers retain the boolean `auth.applied` contract.

An independent monotonic watchdog closes an affected relay as unavailable when proof
reaches 1,900 ms old, leaving 100 ms for socket teardown within two seconds,
including while a recheck is stuck. Initial proof starts before admission reads access;
receipt preparation and delayed dispatch replies consume that same lifetime. Successful
checks date refreshed proof from the start of their reads. They never extend permit expiry or reopen a closed
relay. Typed recheck failures distinguish proved revocations and spending stops from
store, IAM and current budget-writer failures. `BudgetActor.requireCurrent` checks the
budget stream position outside the money queue, without writing or replaying history.
It waits for unfinished commands first and repeats a read if a command overlaps it.
Slow proof reads cannot hold up reservations, settlements or stops.
A replacement writer or an actor awaiting recovery invalidates proof. Process leader-lock loss also
uses the existing shutdown path.

Startup retries pending receipts every second. Each receipt joins its existing save;
store reads and append retain their one-second deadlines. Routine batches do not overlap.
Shutdown joins every current receipt's save, including those added during an earlier batch.
Exact saved-event checks handle a lost append reply without a duplicate event or socket.
Shutdown stops retries, closes listeners and sockets, clears relay timers, and waits up
to two seconds for saves and active rechecks, including after an earlier shutdown signal.
A hung dependency may finish later; it cannot reopen a relay.

Admission fixtures stop both event delivery and the job workers before testing shutdown.
Stopping event delivery alone leaves pg-boss polling and PostgreSQL idle timers running.
Those callbacks can create timers during the fake-clock shutdown check. The check still
requires zero timers. A separate startup test counts all four owned timers before closing:
receipt retries, access checks, the proof watchdog and permit expiry. It requires zero
after shutdown and again after a waiting access check finishes.

Scope cutoff for PR 2g: crash markers, crash reconciliation and authorised receipt reads
remain for the next part. No crash proves zero bytes. `models-main.ts` supplies its private decision URL and enables supervised web requests.

Own checks use real NATS, PostgreSQL, OpenFGA and the pinned gateway. Tests cover organisation domain-list changes, member removal, assistant inactivity, ended turns,
conversation closure, changed generation, spending stops, harmless updates, narrow reads,
private directories, retained-file refusal, restart deduplication and permit reuse.
Fresh-install qualification: NOT RUN. Outage tests use recording sockets, fake clocks,
barriers and disposable NATS, PostgreSQL, OpenFGA and gateway fixtures. The SDK-outage
regression uses the existing Apache-2.0 `@openfga/sdk` 0.9.7 as a declared test dependency;
no runtime dependency or installed version changes.

## Scheduled connection scans (P3-8 PR 3f; Part of #49)

`scanConnections` receives the configured worker silo and passes it to every page check.
It runs one pass at startup, then on a fixed 15-minute timer. Tests pass
shorter intervals. Pages run sequentially to the end; ticks during work are skipped.
An unknown page waits for the next tick with the same private continuation. A second
consecutive unknown page discards that continuation and the next tick starts from the first page.
A successful page clears the consecutive-unknown state.
Abort stops further list requests and waits for the current bounded page to finish.
Logs contain fixed text and examined/deleted counts only; the loop returns no page data.
The worker shares custody with the cleanup reaction and starts scanning only after
subscription checks. Replay never starts the loop. No new setting or event is needed.
Tests use real NATS/PostgreSQL and HTTP custody, including exhausted retries, restart,
late activation, pagination, slow/unknown pages and dispatch during a hanging list.
The exhausted-retry test waits for the real PostgreSQL lock without an acquisition
deadline in its fixture. Production keeps the 100 ms acquisition deadline, covered by
the separate contention tests. That deadline includes opening a database connection;
expiry can consume a queue attempt before it sends DELETE. A failed job alone therefore
does not prove six DELETE requests were sent. The fixture passes its isolated database
directly to the cleanup handler and records the number of DELETE requests in each attempt.
It waits for `deadLetters` to report the failed original before asserting six attempts,
one DELETE per attempt and five retries. It then checks interval cleanup and that the
same failed original remains saved.
The bearer connection fixture also waits for its real database lock. Its custody-error
tests must reach custody before checking the refused save. The explicit contention test
passes the production database adapter and keeps the 100 ms deadline.
The scan fixture waits for the page-completion log callback. It has no separate polling
deadline that can expire while a slow page is still running; the test timeout still applies.
The shared candidate fixture uses the same waiting database adapter as the retry test.
The two contention tests use the production database adapter for the competing operation
and keep its 100 ms acquisition deadline. Their lock holder waits for its real lock.
Other cleanup tests wait for their real lock so a slow
connection cannot replace the condition they intend to check with an early refusal.
The 53-candidate paging test awaits every stage, checks all 53 copies exist before
scanning, and compares the full list of returned names with the saved names.
Each name must also have exactly one deletion
with the original UID and resourceVersion. Both uninterrupted and restarted scans keep
these checks. The restart waits for its remaining page to finish before checking deletion.
A regression advances the monotonic clock by 101 ms on each of the first two real pool
acquisitions. With the production acquisition deadline, it reproduces main run 40102123525:
the first page examines 25 candidates but deletes only 23. Those connections arrive too late
to use their locks, so reconciliation retains the candidates. The fixture waits for the
real locks without changing production's 100 ms limit. No sleep or retry is added.
A second regression advances the same clock during one real pool acquisition before
idle cleanup. It reproduces an early retained result rather than the expected deletion,
then passes with the shared waiting fixture.
The paging fixture reads its one saved revocation from NATS before starting the scan.
All 53 generations share that unchanged history. Its read fixture checks the requested
profile and starting position, then returns fresh copies of the saved rows. It restores
live reads before checking that the event store still holds exactly one revocation.
This keeps per-candidate live read deadlines out of a test about paging. Other cleanup
tests keep their real NATS reads, including the history-failure and late-activation cases.
A regression fails the second and third live reads. Without fixed history, the first
page again examines 25 candidates but deletes 23. The paging fixture uses the confirmed
history instead, without retrying a failed candidate or weakening its exactly-once checks.
The mixed-page test uses two real NATS stores and retains the other silo's current copy
without adding anything to the worker's store. Timer tests check the default at 899,999
and 900,000 milliseconds and retry an unknown page after an intervening success.
Row 3 is complete apart from live qualification. Live Kubernetes, provider and
fresh-install qualification: NOT RUN. Next for #49 is row 4, company opt-in and selection.

### Cleanup checks under load, 24 October 2026

Source: `0262b63d5eec38dbc95b8a8a6cd0e220d6c739ed`. Run in this branch's worktree after `npm ci`, with
Node 22.23.3, real NATS fixtures and disposable PostgreSQL 17.6 databases.
The PostgreSQL container uses a dynamically assigned loopback port and is removed
with its volume after testing. A fresh application install was not run.

PASS: full lint, typecheck, Knip, changelog checks and the event catalogue (153 types).
PASS: event security rules (438 tests); their file and event contracts stayed unchanged.
PASS: seven focused cases covering paging, history failure, slow connections and contention.
The full-file runs below also cover the requirement to run changed tests twice.

Expected FAIL: the three failing-first commits reproduce two slow lock acquisitions
(`f4a1d3e42`), one slow acquisition before idle cleanup (`8170e9aac`), and two
unavailable history reads during paging (`00eca82f1`). The paging failures both show
25 examined and 23 deleted. The original main case finished in 707 ms.
It changed deletion counts, not examination counts. Candidate names are unique and sorted.
All saves finish before scanning. Retention after a dependency refusal changes deletion counts.
Production retains that behaviour and its deadlines.

Earlier attempts stay recorded below. Waiting for the real lock fixed the idle
cleanup failure found during the first parallel run. A focused contention check then
failed before its holder acquired a lock; the final fixture waits for the holder and
keeps the production deadline on its competitor. The later paging failure at `e112f77ae`
remained FAIL. Temporary diagnostics did not capture which dependency caused those
refusals. A separate controlled history failure reproduced the same count mismatch.
The final paging fixture loads its confirmed history before scanning.
An initial lint check rejected the async history fixture; the final source fixes it.

| Earlier attempt | Source | Run | Target | Companion |
| --- | --- | --- | --- | --- |
| Initial checks | `eb45b4c35` | 01 | PASS 122 passed, 0 failed | PASS 27 passed, 0 failed |
| Initial checks | `eb45b4c35` | 02 | PASS 122 passed, 0 failed | PASS 27 passed, 0 failed |
| Initial checks | `eb45b4c35` | 03 | PASS 122 passed, 0 failed | PASS 27 passed, 0 failed |
| Initial checks | `eb45b4c35` | 04 | PASS 122 passed, 0 failed | PASS 27 passed, 0 failed |
| Initial checks | `eb45b4c35` | 05 | PASS 122 passed, 0 failed | PASS 27 passed, 0 failed |
| Initial checks | `eb45b4c35` | 06 | PASS 122 passed, 0 failed | PASS 27 passed, 0 failed |
| First parallel run | `eb45b4c35` | 01 | PASS 122 passed, 0 failed | FAIL 121 passed, 1 failed |
| Shared lock wait | `4758bdd0e` | 01 | PASS 123 passed, 0 failed | PASS 123 passed, 0 failed |
| After waiting for locks | `e112f77ae` | 01 | PASS 123 passed, 0 failed | PASS 123 passed, 0 failed |
| After waiting for locks | `e112f77ae` | 02 | PASS 123 passed, 0 failed | PASS 123 passed, 0 failed |
| After waiting for locks | `e112f77ae` | 03 | PASS 123 passed, 0 failed | PASS 123 passed, 0 failed |
| After waiting for locks | `e112f77ae` | 04 | PASS 123 passed, 0 failed | PASS 123 passed, 0 failed |
| After waiting for locks | `e112f77ae` | 05 | PASS 123 passed, 0 failed | PASS 123 passed, 0 failed |
| After waiting for locks | `e112f77ae` | 06 | FAIL 122 passed, 1 failed | PASS 123 passed, 0 failed |
| Saved history | `266c8f6a4` | 01 | PASS 124 passed, 0 failed | PASS 124 passed, 0 failed |

The initial companion ran `bearer-connections.test.ts`. Every later companion
ran the full `connection-custody.test.ts` file alongside the target.
Twelve targeted diagnostic runs passed three paging cases each; both diagnostic
full-file companions passed 123 tests. Those runs did not replace a failed result.

The final sequence starts a fresh target and companion process together for each row.
Both run the full file with `nice -n 10`, one Vitest worker and separate service fixtures:

```sh
nice -n 10 node node_modules/vitest/vitest.mjs run \
  libs/models/test/connection-custody.test.ts --maxWorkers=1 \
  --reporter=default --reporter=json --outputFile.json=<per-run-file>
```

| Run | Target | Companion | Target elapsed seconds |
| --- | --- | --- | ---: |
| 01 | PASS 124/124 | PASS 124/124 | 187.01 |
| 02 | PASS 124/124 | PASS 124/124 | 169.69 |
| 03 | PASS 124/124 | PASS 124/124 | 190.89 |
| 04 | PASS 124/124 | PASS 124/124 | 207.55 |
| 05 | PASS 124/124 | PASS 124/124 | 145.19 |
| 06 | PASS 124/124 | PASS 124/124 | 115.06 |
| 07 | PASS 124/124 | PASS 124/124 | 116.92 |
| 08 | PASS 124/124 | PASS 124/124 | 113.63 |
| 09 | PASS 124/124 | PASS 124/124 | 163.21 |
| 10 | PASS 124/124 | PASS 124/124 | 173.48 |
| 11 | PASS 124/124 | PASS 124/124 | 139.27 |
| 12 | PASS 124/124 | PASS 124/124 | 143.56 |
| 13 | PASS 124/124 | PASS 124/124 | 142.23 |
| 14 | PASS 124/124 | PASS 124/124 | 144.19 |
| 15 | PASS 124/124 | PASS 124/124 | 194.92 |
| 16 | PASS 124/124 | PASS 124/124 | 174.01 |
| 17 | PASS 124/124 | PASS 124/124 | 131.61 |
| 18 | PASS 124/124 | PASS 124/124 | 126.6 |
| 19 | PASS 124/124 | PASS 124/124 | 111.01 |
| 20 | PASS 124/124 | PASS 124/124 | 149.38 |
| 21 | PASS 124/124 | PASS 124/124 | 167.56 |
| 22 | PASS 124/124 | PASS 124/124 | 151.94 |
| 23 | PASS 124/124 | PASS 124/124 | 150.08 |
| 24 | PASS 124/124 | PASS 124/124 | 127.72 |
| 25 | PASS 124/124 | PASS 124/124 | 139.19 |
| 26 | PASS 124/124 | PASS 124/124 | 148.35 |
| 27 | PASS 124/124 | PASS 124/124 | 174.13 |
| 28 | PASS 124/124 | PASS 124/124 | 187.47 |
| 29 | PASS 124/124 | PASS 124/124 | 172.81 |
| 30 | PASS 124/124 | PASS 124/124 | 146.7 |

Logs, JSON results and CSV rows for every attempt are under `/tmp/ci-flakes-10/`.
The final 30 pairs are in `final-30/`. Earlier failures remain FAIL for their recorded source.
NOT RUN: the full root suite and fresh-install journeys, as scoped. CI is left to the
orchestrator after the draft pull request is opened.

## Declared tool evidence for mode changes

`setToolPolicy` requires both explicit zero cost and saved approval details for Allow
and Ask. It cannot fill missing declarations. Exact review uses the same requirement
in `reviewedToolChoices`; the projection checks it again when applying mode events.
History still loads before the two-second authority check. No access streams changed.

## Tool permissions immediately before sending

Ordinary MCP permits call `currentAuthority` again during dispatch, including after
`tool.dispatch_started` is saved. This queries current IAM permissions and their
applied event receipts. It reuses the conversation history loaded before admission
and the original two-second deadline; it reads only the small access streams.
The existing activity check still catches later turn stops and access changes.

`apps/server/test/integration-access-gateway.test.ts` proves the published HTTPS
path. Pausing OpenFGA after a saved start previously returned 200 and sent the call.
The regression requires refusal with no new upstream connection or bytes, alongside
a successful control, separate admission evidence and fresh-call refusal. The same
matrix covers product grant and group commands while IAM application is paused.
Fresh-install qualification is NOT RUN.

## Shared test ports

The nine former `freePort` copies now use `@opencrane/event-store/testing`.
Each Vitest worker uses 200 ports, starting at `20000 + VITEST_POOL_ID * 200`.
Workers 0 to 24 are supported. The helper skips `EADDRINUSE` and stops after
200 attempts. This keeps ports below 25000, away from the secondary dev stacks
at 25100 and 25200 and the Linux outgoing range starting at 32768.
Separate test runs can share worker ids, so listeners are checked before use.

`startGateway` keeps the last ten stderr lines after removing private details.
Only recognised startup and bind failures reach errors; other lines are withheld.
The port-conflict tests occupy a real readiness port and check the reported cause.
The admission benchmarks pause the first grant read until the cold request is refused.
That request must return 403, record Deny and hold no money. Background event delivery
stops before loading grant history. Catch-up is joined directly, with a separate
two-minute limit, as before; no admission retry loop is used. One successful warm-up precedes
the measurement. Both calls must return 200. The measured call adds exactly one
reservation, reads no old grants and finishes within two seconds. Neither successful
hold is settled. The separate saved-Allow timeout test retains its 503 refusal and
requires the unsent hold to settle at zero without releasing an earlier hold.

## Native recovery regression checks

`native-budget.test.ts` advances both clocks by 2,100 ms after a 110-cent hold.
Recovery refuses without another hold, decision or dispatch, with and without writer
restart. A second case starts recovery at 1,700 ms and crosses the original deadline
while saving the decision; it refuses dispatch and releases the unsent hold at zero.
`native-retry-identity.test.ts` checks each excluded call fact before later validation,
pins the silo and native namespace, and tries valid competing roots and bindings.
Each competitor succeeds with a distinct call id, but cannot replace the original hold.
An older native hold without a saved expiry remains held and cannot be recovered.
A decision-history read that crosses the expiry refuses before saving a missing decision.

## Verified personal bearer keys

The [personal-key API](../../docs/api/personal-keys.md) describes the product flow.
`savePersonalKey` composes the existing bearer save with current member and server-grant
checks and `verifyBearerIdentity`, which calls only the admin-chosen read-only tool. Its bounded HTTPS call precedes staging and the single append.
`connection.created` or `connection.refreshed` holds safe verification metadata beside
its existing activation references. The stored key stays in the existing custody adapter.
`selectedPersonalAccount` shares bearer and OAuth eligibility between selection, turn
admission and release. `connection-account.ts` owns profile binding and account identity
comparison. A changed account cannot restore a selected profile. Legacy unverified keys
remain unavailable to the broker. The custody reader selects its explicit bearer format
only after the existing broker checks and release audit; its default remains OAuth.

## Explicit personal account selection (P3-8 PR 4a; Part of #49)

Base dependency #523 landed as `e3f593bf6d41ae465e3c49cb43f7444c4120c968`.
`connection-selection.ts` exports the checked command used by the own-selection HTTP route.
`changeConnectionSelection(store, binding, userId, input)` takes the authenticated user
separately. Strict input has action (select/clear), serverId, connectionId, changeRef and
expectedSequence. Select also requires profileId and the checked profileRevision.
Personal selection accepts `allowedAssistantIds` (at most 100). Each change uses the
same conditional append and raises the selection revision. Omitted lists preserve
the existing consent on a new selection; original retries preserve their saved fields.
`assistantMayUsePersonalKey` interprets an absent list as the owner’s own personal
assistant only, using its saved creation event. An empty list allows nobody.
Tool preparation, personal call preparation and final release share that decision.
`personal-tool-context.ts` prepares the route, policy and signed selection before
the decision starts its short access check. Route and account preparation reuse
one MCP history. `readPersonalKeyAssistant` retains the first assistant creation
event for legacy consent and checks only new rows before every use. Turn preparation
reads this summary alongside the selected account check. The shared call-context type lives
with personal account facts, so MCP parsing does not import its caller.
Release still checks the exact selection revision before and after custody reads.
The command takes optional `SelectionDependencies` as its fifth argument.
The reader takes optional `PersonalSelectionRead` settings as its fifth argument.
Clear has no profile fields. It names the saved connection when a choice exists,
even after re-registration clears the current installation. With no saved choice,
it names the current installation. Select requires the current installation and an
accepted review of the latest tool list. Bearer saves share this server check.
The caller cannot choose another owner. Receipts contain status, sequence and changeRef. Reusing a reference with changed fields conflicts, including after
broker deduplication expires. Concurrent identical commands recover the original receipt.

The command reads profile, control and server facts before member/tool access checks.
It keeps any history or conflicting-retry error until current access has been checked.
A removed member receives the same refusal whether those reads succeed or fail.
It checks applied grant and team receipts and watches their exact streams. The event store
repeats the checks inside one conditional append and binds them to the global log position.
An unrelated concurrent append can therefore refuse a save; callers may retry unchanged.
No conversation history enters the two-second access check.

`foldConnectionSelection` rebuilds the explicit choice from
`connection-selection-<user>-<server>`. `readConnectionSelection` checks current facts
and access once. Replay keeps the highest observed position; older rows cannot restore
a cleared choice. Missing, cleared, rotated, revoked, disabled, incomplete and replaced
profiles choose nothing. Selection preserves the saved identity status and never grants access,
reads custody, calls a provider or falls back to another profile. Connecting never selects.
Tests use bearer fixtures with real NATS, PostgreSQL and OpenFGA. Company opt-in is
recorded separately below. Personal key entry, verified selection and per-call release
use this same selection. Company-account live turns remain later work.

The expired-catalogue fixture derives both dates from one timestamp. Its five-minute
lifetime must remain valid even when the clock advances between reads. A regression
advances the clock by one millisecond per read, checks the discovery data against its
schema and still requires `Selection conflict` without saving a choice.

## Spending call accounting (P4-26 row 8, first part)

`readSpendingCalls` supplies the server’s
[call spending API](../../apps/server/README.robot.md#bounded-call-spending).
It returns 20 rows by default, at most 50, plus `next`, the last reservation position when another page
exists. Pass that position as `after` with the same silo and filters. Indexes cover
silo/position, payer, assistant and both filters, with or without `month`.
The optional `month` is strict `YYYY-MM` with months 01–12. It selects the original
UTC reservation month from the saved time, including charges recorded later.
Older open holds still reduce current capacity even when this page omits them.
Each query shares a two-second
read deadline by default; callers may supply their remaining deadline. Returned
`sequence` and `generation` describe the budgets checkpoint read before the rows;
they do not promise an immutable snapshot across pages. Later settlements keep the
original position. No read loads `model_budgets` or reads event history.

`accounting.ts` owns the existing budgets projection and its new `model_budget_calls`
table. It uses the shared budget fold. Rows keep the original identity, time,
attribution and settlement evidence. A null settlement means no charge has
been confirmed. Zero is a confirmed amount except for an explicit unknown
placeholder. Missing usage remains reviewable. Conflicts count once at the
largest recorded amount. No private call text is copied.

Version 7 rebuilds totals, calls and effects using reported usage only.
It replays installed data and replaces all four tables in one transaction,
retaining reader grants, event receipts and the checkpoint. Verification compares all
four tables, reading call and effect rows in batches of 200. An incomplete legacy
call that the shared budget fold cannot read makes the upgrade and reader unavailable;
it does not invent attribution or claim an empty result. Missing upgrades also refuse.
The existing actor remains the only money writer. Replay receives only an event
reader, runs no reactions, and cannot dispatch, settle, release or schedule work.

`test/accounting.test.ts` uses real NATS/PostgreSQL and actor writes for two payers
and assistants, mixed paging, conflicting/duplicate settlement, UTC rollover,
upgrades, locked-read deadlines and replay equality. Existing root tests still exercise the same projection.
Callers must check current finance access once after loading. There is no authority
fence on this read. Effect detail, impact previews, root/routine joins and screens
remain later work. Fresh-install qualification: NOT RUN.

### Saved effect accounting records (P4-26 PR 8d; Part of #108)

The exported `readSpendingEffects` in `accounting.ts` reads `model_budget_effects`.
It returns 20 records by default, at most 50, selecting one extra row to find the next
page. `after` is the last returned original event position; optional `permitId` narrows
the silo's records. Both query shapes have ordered indexes. `sequence` and `generation`
describe the checkpoint read before the rows, as with call reads. These are not snapshots
across pages. The shared read deadline defaults to two seconds. Missing tables,
outdated versions and expired reads refuse; there is no history or budget JSON fallback.

Each saved observation, uncertainty or resolution keeps its own event id, position,
time, type, outcome and applicable integer cents. Zero differs from a missing amount.
Redelivery keeps one row; conflicting observations keep separate rows. Resolver and
change references require the matching server, human and permit binding used by resolution
receipts. Evidence references, usage, private work fields and event payloads are not copied.
A saved resolution does not confirm an outside effect, settle money or release a hold.
Late records leave the call's original month and hold unchanged.

The existing budgets worker writes these rows in the checkpoint transaction. Replay
checks every comparison batch and replaces the tables together, without reactions or
event appends. `test/accounting.test.ts` covers mixed paging, duplicate delivery,
resolver identity, late evidence, bounded indexed reads, missing/locked tables,
old-version upgrades, grants, corruption beyond the first batch and replacement rollback.
Callers must check current finance access once after loading, including failed loads.
The server exposes it through the [saved effect API](../../apps/server/README.robot.md#bounded-saved-effect-spending).
The reader itself grants no access and changes no settlement or hold.

## Exact saved tool-mode receipts (P4-27 PR 7a; Part of #109)

`readToolModeChange` loads only the requested MCP stream, with a ten-second read
limit, then checks current Owner/Admin access once, including after a failed read.
It uses no write authority fence. A receipt requires the exact silo, stream, event
id, change id, `mcp.tool_mode_set` type, server source and authenticated human actor.
The saved `setBy` must agree. Other actors and operations return Unknown.
The helper selects safe saved fields explicitly; it never copies the event payload.

`setToolPolicy` reads the saved event after append or exact retry and returns the
same receipt. Retry checks also compare the original write position, found from the
preceding stream event. Later mode choices or catalogue changes do not replace that receipt.
The GET reports current policy availability separately and never grants requester
or assistant access. It makes no provider request, discovers nothing and appends
nothing. Replay retains the original event reference, time and sequence.
Other integration commands and fresh-install qualification remain outside this part.

`readApproval` reuses `readComputerControl`. Only a verified control with the exact
assistant and affected turn can cancel. Computer identity before the approval request
supplies its computer id and generation, including older resume records without a new
generation. A newer replacement cannot cancel consent from a different generation.
The existing conditional append and readback save one `approval.cancelled` with
`cancelReason: takeover`. Concurrent readers and a racing decision reload the saved
result. Used consent retains dispatch evidence and cannot retry during matching control.
History loads do not add conversation or computer streams to access watches.

`readApproval` accepts `deferInvalidation` for HTTP commands. It returns the saved
state plus a prepared `invalidation` event without appending. After the server has
checked ownership and write authority, `decideApproval` confirms access and saves
that event with the checked sequence and deadline. A refused command saves nothing.
The command never reloads full conversation history inside that short check.

## Agent correction and forget decisions (Part of #97)

Strict `correct` and `forget` inputs use the existing signed memory route and original
expiry. Correct uses the HTTP replacement fields plus scopeId, memoryId, dependsOn
and recallProof. Forget uses scopeId, memoryId, commandId, expectedRevision and recallProof.
Both require the requester's person scope, saved requester/assistant read AND write
grants, both current OpenFGA permissions and the selected tool's reviewed zero-cost Allow.
Ask returns HTTP 403 with exactly `{status: 'refused', reason: 'memory_tool_configuration'}`
through the gateway and backend, without an approval. Block and missing tools deny.
The fixed refusal allowlist also contains `agent_person_scope_only` and
`memory_tool_unavailable`. Configuration refusals keep the request id in the gateway
response header. Native admission is unchanged.

## Memory preparation request

The models process asks the memory server to prepare recall, Correct or Forget before starting the
short access check or signing the executable control. Preparation uses a separate
`preparing: true` credential with the original two-second signature lifetime.
Only its initial authentication uses that lifetime; loading has its own ten-second
limit. The returned random `preparationId` and `inputGeneration` become signed claims
on the later control. The preparation credential is refused on the execution route.
The memory route allows 15 seconds for the HTTP authorisation response so preparation
can finish. This transport timeout does not extend the signed pass or access deadline.

`prepareMemoryReads` loads turn facts and IAM receipts without retaining a permission
result. `memoryRights` uses those receipts only for already loaded events and checks
current OpenFGA permissions and saved grants again. A new access event with no prepared
receipt refuses the call. Correct and Forget also prepare write-grant receipts.
Their final access checks retain the original two-second deadline and grant positions.
Writes also repeat the current IAM permission queries during final validation; only
reads use the shorter confirmation of saved positions.
Remember and discovery continue to use their existing paths.

### Loaded memory receipt preparation

`prepareLoadedMemory` prepares IAM receipts for every scope already loaded by the turn,
including scopes absent from the next tool request. It shares the receipt reader with
`prepareMemoryReads`. `loadedMemoryRights` reuses those receipt facts for the selected
scope, group membership and current authority checks. It still reads current saved grants
and checks current OpenFGA permissions. New events without prepared receipts refuse.
Preparation runs before the original two-second access check. It does not add conversation
streams to the watched access streams. The same preparation also serves turn renewal.

## Recovery after a catalogue check fails

The watch waits for a real read before recording a startup result. If saved evidence
has already expired, it records that failure after capture and before reopening calls.
If a successful unchanged capture loses its conditional append to another command,
the watch checks the latest saved catalogue identity, schema and revision declaration.
It keeps the review only while the earlier saved evidence remains fresh. It uses the
saved dates for local freshness and makes no second append attempt. Changed tools and
expired evidence still end old approvals. Write errors still save a failed check and
hold calls.
Failed checks clear `expiresAt` and advance `policyRevision`. They keep publication,
its acknowledgement and any existing drift hold. An unchanged check renews dates only.
This restores availability for an unchanged acknowledged publication, while old approvals
stay cancelled. A genuine change clears the receipt and keeps every tool held for review.
The live gateway acknowledgement is still required for every published call.
A gateway restart renews the member receipt after its exact live observation. Status
then reports Ready for the new process, before and after catalogue replay.

`mcp-dispatch.test.ts` checks watch replacement, failed capture recovery, refused changed
tools and PostgreSQL replay with real NATS, PostgreSQL, OpenFGA and agentgateway fixtures.
`mcp-catalogue-publication.test.ts` uses real NATS and controlled capture and append
barriers to check concurrent publication, one append attempt, saved expiry despite a
later-dated capture, changed or replaced tools and failed writes. Discoveries with
identical tools but a changed connection, account mode or revision declaration keep
the watch closed and make gateway preparation refuse the obsolete publication.

## Current effect accounting (P4-26 PR 8f; Part of #108)

`readCurrentEffects` in `accounting.ts` is internal. It takes a required global log
position, captured by its caller under the same data deadline, then reads 20 rows
by default or at most 50. One extra row determines `next`, the last returned original
reservation position. It selects explicit safe fields from `model_current_effects`,
ordered by silo and position. No event history, saved-effect scan or budget JSON is
loaded by a page. Missing tables or metadata, old versions, a checkpoint behind the
required position, a changed generation and expired reads refuse. All three queries
share one deadline, defaulting to two seconds. Callers must check current finance
access once after successful or failed loading. This helper grants no access.

Each permit has a fixed-size JSON record with safe accounting fields, two observed
amount extremes and the latest resolution outcome/amount. Evidence arriving before
a reservation is retained at position zero and omitted from pages. The projection
uses the effect stream identity, as `readEffect` does. It loads and updates only that
permit. Reservation order, payer, assistant and UTC date remain unchanged; budget and
effect positions report the latest applied records for that permit. Usage, private
work, evidence payloads and resolver details are absent. Page selection omits the
internal amount extremes and resolution fields too.

`currentEffectState` shares the existing detail read's rules. A saved resolution
without accounting settlement stays pending and keeps its hold. Conflicting amounts
remain unknown; accounting supplies the full safety hold and maximum settled cents.
Uncertainty records do not by themselves undo a recorded settlement. These states
never prove an outside action succeeded. Checkpoint and generation describe progress,
not an immutable snapshot across pages; later evidence can update the same row.

The budget projection's apply function uses three database queries per reservation
or settlement. The runner still records receipts and checkpoints separately. One
indexed join reads the budget and the permit's earlier evidence. A second query saves the call.
The third saves the budget and current effect together, inside the runner's existing
transaction. TypeScript still validates the records and calculates all money and state.
Missing joined rows are distinguished from malformed saved JSON, which still refuses.
The query-count regression retains early evidence and checks both the call and budget.
It failed with five queries before this change. The 213-call paging/replay test keeps
all its assertions, two-row pages and its original 30-second limit.

Upgrade and shadow replay compare every 200-row batch and replace all four tables,
receipts and checkpoint together, retaining table objects and reader grants. Failed
replacement rolls back. Tests compare detail reads, two payers/assistants, old-month
holds, zero releases, late/conflicting settlement, duplicate delivery, paging, bounded
reads, missing/lagging/locked indexes, corruption after 200 rows and replacement failure.
Saved-effect volume checks separate verification from repair and upgrade, with a
60-second fixture limit for each case. Production reads still have two seconds.
Replay has only an event reader and starts no reactions or appends. Existing HTTP and
list contracts, money writers, impact, joins and screens are unchanged.
Fresh-install qualification: NOT RUN.

## Approval reply evidence

`readApproval` reads the last dispatch for the last consumed permit using the existing
read deadline. `toolReplied` is true only for `adapter_response_received` with the
same approval and request id. It remains false for transport-only, absent or mismatched
evidence. `outcome_unknown` and the existing `canRetry` checks are unchanged.
No extra history read or event write is added.

## Own saved profile metadata

`readOwnConnectionProfile` accepts the authenticated member separately from strict
server/profile input. It loads exact profile, member/server control and server histories
under one ten-second history deadline, then calls `readActiveMember` once. Failed and
missing loads still check membership. No write deadline or conversation stream is used.
It reuses `foldConnection` and `connectionServer` and selects only safe output fields.
Unchecked bearer saves remain `saved_unverified`; identity-checked bearer metadata is
`verified`, with the account label visible only to its owner. An admin block is reported
separately and prevents use. Revoked, invalid
and incomplete legacy records return unavailable with no generation. Server availability
requires the saved installation and endpoint, a current reviewed catalogue and publication;
it is not a tool permission or reachability claim. Calls require a selected verified
profile and the current per-call access and credential checks.
Any control record blocks use, as in bearer saves and selection. Reads have no custody,
provider, selection, append, wake or release dependency, and never choose another profile.

## Original saved tool reviews (P4-27 PR 7b; Part of #109)

`readToolModeChange` also recognises exactly `mcp.server_reviewed`. It keeps the
same ten-second history deadline and final current Owner/Admin check, including
when loading fails. The original human principal, server source, silo, stream,
event id, command id and `reviewedBy` must all match. Another admin gets Unknown.

The review receipt explicitly selects `changeRef`, `eventId`, `recordedAt`,
`sequence`, `serverId`, `connectionId`, `catalogueDigest`, `policyRevision`,
`reviewRevision` and `reviewedBy`. `reviewRevision` is the saved event's real
sequence, which need not follow the previous server event by one. It copies no
tool list, definition or review description. No event fields were added.

`reviewToolPolicy` rereads the actual saved event after append or exact retry.
It checks the operation, full payload and original expected stream position before
returning the same receipt. Later reviews and broker deduplication expiry do not
replace the first save. Current availability stays separate; the receipt does not
confirm catalogue validity, publication or gateway acknowledgement. Publication
and lifecycle receipt recovery remain outside this change.

## Personal connection list metadata

`loadPersonalProfileMetadata` supplies the same exact profile, control and server
history checks to the admin detail read and the member's paged list. It does not
check access itself. The list loads the page first and checks current membership once,
including after a missing profile or failed history. It never reads custody material.

## Original personal connection receipts

`readOwnConnectionChange` takes the authenticated member separately from strict
server/profile/change input. It reads one exact profile stream with a ten-second deadline,
then checks current membership once, including after missing or failed history.
The original create, rotation or owner revocation must match the derived operation id,
command reference, silo, stream, source, human principal and validated payload identity.
The existing event schemas and profile fold check the original position and generation.
Later changes do not replace the original receipt. Conflicting references, closures and
malformed records return unknown; missing evidence never permits a resend.
Receipts describe local changes only. Current metadata has its own reader, and upstream
identity status reflects the original saved verification. No custody, provider, append,
selection or release is involved in reading the receipt.

## Original saved tool publications (P4-27 PR 7c; Part of #109)

`readToolModeChange` also recognises exactly `mcp.server_published` with the full
publication intent schema. Legacy publication records cannot confirm a command.
The silo, server stream, event id, command id, trusted source, human principal and
`publishedBy` must agree. The payload's command id must match too. Conflicting
records with the same event or command reference cannot confirm a receipt.

The receipt selects only `changeRef`, `eventId`, `recordedAt`, `sequence`, `serverId`,
`reviewRevision`, `fragmentDigest` and `publishedBy`. Time and sequence come from
that original stored event. The review revision and digest come from its payload.
Later withdrawal, discovery, review or publication cannot replace those facts.
The existing separate availability object still grants no person or assistant access.
A saved intent does not confirm gateway acknowledgement or current availability.

`publishToolPolicy` uses the same saved-event verification as review and mode writes.
After append or exact retry, it rereads the stored event within ten seconds and checks
its identity, full payload and original preceding stream position. A changed actor,
payload or original expected position conflicts, including beyond broker deduplication.
Reads retain the ten-second history limit and one final current Owner/Admin check,
including after failed loading. No read uses a write authority fence.
Lifecycle receipts, screens and fresh-install qualification remain later work.

## Bounded current effect pages (Part of #108)

`readCurrentEffects` accepts only a finite continuation query with a limit from 1 to 50.
It reads indexed rows for the configured silo and preserves reservation order. A page
returns only permit id, original position, payer, assistant, reservation time, exact held
and settled cents, state, conflict and the two saved effect positions. Missing amounts
remain null. Pending resolutions do not prove settlement, and a conflict can retain a
charge and the full hold.

The continuation binds the route, silo, limit, projection generation and last position.
It cannot be reused across routes, silos, limits or projection rebuilds. The server captures
progress once and shares the two-second deadline across capture and the bounded queries.
This reader never loads an event history, budget JSON or conversation. It does not append
events, settle, release or call an upstream service. Missing or unusable projections stay
unavailable. Fresh-install qualification: NOT RUN.

## Original personal account selection receipts (Part of #49)

`readOwnSelectionChange` takes the authenticated member separately from strict server/change
input. It reads only `connection-selection-<member>-<server>` under a ten-second deadline,
then checks current membership once, including after missing or failed history.
It reuses selection payload and identity validation. Every record must match the exact
silo, stream, source, human principal, user and server, with a derived event id and the
preceding expected position. Repeated references and malformed history never confirm.
The receipt describes the original select or clear, with its event id, time and position.
Only select includes the original profile id and revision. Current tool access and profile
usability are separate; rotation, revocation and admin blocks cannot rewrite the receipt.
No custody, provider, append or release work occurs in this reader.
The selection POST calls the exported checked command separately.

## Typed selection command refusals

`SelectionInputInvalid` identifies invalid command input. `SelectionConflict` identifies
stale facts or changed retry payloads. Tool permission denial uses `MemberAccessRefused`;
unavailable permission checks remain dependency failures. HTTP maps types to fixed replies
without matching error strings or returning causes. History loads before the short write
check, but access refusal takes precedence over history errors. Original receipts and
clear-after-replacement behaviour are unchanged.

## Budget writer recovery

`budget-writer.ts` retains the exact pending event, expected position and publication
evidence before calling `store.append`. It tracks ready, recovering and ownership-lost
states. Recovery reads after the last successfully applied position and recognises its
own pending command before checking for another writer. Only managed-provider switch-on
may otherwise advance history without stopping the actor. Its reservation restriction stays.

Unchanged conditional refusals retry with both subject and global conditions and the
original access callback. Without that callback, unchanged contention is refused. Definite
non-publication and input collisions refuse one request. Unknown results block decisions
and releases until a complete recovery read succeeds. An empty read never disproves an
earlier delayed publish. If it remains unresolved, the existing lease-controlled writer
replacement and startup append must exclude that write before replay can serve requests.

Saved duplicates apply their original payload once without moving the position backwards.
Recovery checks every intervening event before accepting a duplicate. Another writer's
change stops the old actor before it can overlook that writer's recorded charges.
Application failures restore the last good state before replay retries the saved row.
Admin ceiling history is prepared outside the money queue, using its existing ten-second
read limit. The access check then starts its two-second limit. Its exact deadline passes
through queue waits, recovery, publishes and final checks. Callers with an existing access
deadline keep that earlier limit during preparation too. After queue waiting, the actor
reads only events added since preparation to find a concurrent save of the same command.
An identical payload returns that saved receipt before checking the requested revision;
a changed payload or administrator still conflicts. The catch-up read and final access
check share the original deadline. A late
saved admission keeps the hold but grants no send. An already expired request cannot
publish a release either; existing later evidence checks can release an unsent hold. `requireCurrent` refuses while recovery
is pending. Restart and replay preserve admissions, root allowances and integer-cent holds.
Before a saved child root starts, the actor catches up with budget events and checks
its remaining cents and all current ceilings. A lower ceiling can refuse the start
even when the root was allocated earlier.

A failed final check retains private evidence of its own newly saved admission on that
error instance. Egress consumes this evidence once to record the existing refused outcome
before relay registration. Generic errors and earlier admissions provide no such evidence;
this does not restore consent or a send permission.

Budget writer recovery is the first part of #576's correction, superseding #671.
The approval retry behaviour is described below. Existing evidence and binding checks stay.
The retained 53/60 approval-load result and the replacement-path checks are recorded in
[the retry diagnosis](../../docs/process/budget-approval-retry/diagnosis.md).
`test/budget-recovery.test.ts` covers delayed publication, failed recovery reads, saved
payloads and failed application. The two named call-retry and root-budget money tests stay unchanged.

## Company account opt-in (P3-8 PR 4b; Part of #49)

`changeCompanyOptIn(store, binding, memberId, input)` takes the member from authenticated
context. Strict input names serverId, connectionId, registrationRevision, enabled,
expectedSequence and changeRef. Current owner/admin membership supplies authority.
History loads with a ten-second limit before the two-second write check. Membership
refusal takes precedence over failed history and conflicting retries. Only the small
membership and ownership streams enter the access check. The server position is checked
inside the conditional append, which also guards the global event position.

One event is saved on `connection-company-<serverId>`. The silo, subject and changeRef
produce its deterministic id. Exact retries return the original receipt, including
after disable, re-registration or broker deduplication expiry. Changed inputs or actors
under that reference conflict. Unknown append results remain unavailable until retried.
The receipt has enabled, sequence and changeRef; it confirms a saved choice, not current use.

`foldCompanyOptIn(rows, installation)` requires the current silo, serverId, connectionId
and registrationRevision. Absence means disabled. Re-registration invalidates old opt-in,
even if discovery reuses the connection id. Old duplicate rows cannot restore removal.
Replay starts no work. The command grants nothing and touches no custody or provider.
Personal `connectionServer` eligibility is unchanged. Company profiles, selection,
release, dispatch, HTTP, UI and OAuth remain later work. Fresh-company qualification: NOT RUN.

## Approval retry after an unsent refusal

`readOriginalCallStatus` reads the original approval, each used permit's decision
and dispatch record, and the computer's turn state. It never appends. A matching
models decision and dispatch record must name the same silo, approval, logical
request, permit, conversation, turn and server. Only `connection_refused` and
`adapter_dispatch_refused` prove non-dispatch. A live original turn and a matching
retained-call signal expiring within five seconds are also required for `eligible`.
Missing records and mismatched observations return `unknown`. An ended turn,
computer loss, replacement ready record or expired approval returns `ended`.
The bridge signal is an optional read input; no production bridge supplies it yet.

HTTPS `mcp-dispatch.ts` saves a confirmed `tool.dispatch_started` before budget
admission. Both steps share refusal handling. Before opening the upstream connection,
a refusal can close that exact start with `tool.dispatch_recorded`, `not_dispatched`
and trusted `adapter_dispatch_refused` evidence. Decision, start, connection,
generation, record digest and review revision must still match.

The existing `approvals.ts` retry path checks requester, reviewed arguments, expiry,
turn, grants and current access. It saves an explicit replacement use; it never
reuses the consumed permit or resends automatically. Missing or uncertain starts,
missing observations, generic 403 replies and budget non-publication alone grant nothing.

Refusal evidence history, append and readback share one extra second solely for
recording proof. Sending keeps the original access deadline. Incomplete proof leaves
retry unavailable until recovered. Optional recorder deadlines preserve existing
callers; only finite deadlines enter append commands. Private diagnostics contain
fixed stage/reason labels, elapsed milliseconds and remaining access milliseconds.
They contain no exceptions, arguments or permits. No event or HTTP schema is added.

Each MCP request keeps one reader for the immutable authority rows at its original
access-check position. Initial admission and later dispatch checks use those same
rows. Every check still reads live IAM receipts and permissions, then checks later
access, turn and memory events. The reader belongs to one request; it stores no
permission result and does not survive into a retry. Failures remain failures.

A conditional approval-use conflict rereads the saved approval state within the
original deadline. The refused caller therefore sees `approval_outcome_unknown`
after another request consumes consent, rather than its stale `approval_approved`.
Neither that read nor a duplicate receipt can grant a send.

The HTTP tests synchronise both approval-use attempts after both read the restore.
Extra tests charge 300 ms to each full member-history read, while real fixture
services and timers continue running. They retain the original deadline and prove
that repeated reads cannot prevent the admitted request from sending once.

The HTTP tests cover both refusal races, missing/lost starts, incomplete evidence,
exact saved counts and zero held/settled cents for the free tool. Existing forged
proof, changed binding, lost reply, revocation and paid hold tests are retained.
The [receipt](../../docs/process/budget-approval-retry/receipt.md) records own checks
and unresolved failures. Fresh-install qualification remains NOT RUN.

## Admin personal profile metadata

`readAdminConnectionProfile` accepts the authenticated actor separately from strict
user/server/profile input. It reads exactly the profile, member/server control and server
histories under one ten-second deadline, then calls `readActiveMember` once for admin
access. Missing and failed loads still check current access; refusal takes precedence.
It uses no write check, stream-position polling or conversation history.

The existing profile and server folds supply lifecycle and availability. A valid original
personal activation is required before exposing bindings. OAuth needs its valid start,
claim and creation history; the first event alone is not an activation. Foreign,
company, validation and incomplete legacy targets reveal none. Rotation and revoke
keep the exact profile sequence; any valid member/server block covers replacement
profiles too. Saved identity stays unverified and `callsAvailable` stays false.
No custody, provider, append, selection or release operation runs. Mutations and
projections are outside this read.

`readAdminDisableChange` checks the original disable reference on the member/server
control stream. It loads profile and control history under one ten-second deadline,
then checks current admin membership and OpenFGA once. Only the original actor can
confirm an exact saved event. A missing or unproved event returns unknown; a failed
history returns unavailable after the access decision. The reply allows only the
original id, time and sequence, the current control revision, block and profile status.
It neither appends nor reads credential material.

## Connection lock acquisition checks

Part of #576. The 100 ms acquisition budget expired while a loaded test worker
was waiting for PostgreSQL, before staging or any access check started. The
fixtures already wait for PostgreSQL readiness and create separate databases.
Lock names cannot collide across those databases.

Before the fix, both affected files ran together with `--maxWorkers=2`, pinned to
the same two CPUs as another test run. The first two runs passed all 124 tests
(96.47 s and 107.96 s). The third failed the same server test reported by CI:
`keeps the original receipt after rotate and tool grant loss without restoring selection`.
A temporary test-only wrapper printed `Database lock acquisition cancelled or expired`
after 105 ms. That run had 123 passes and one failure (115.22 s). The wrapper printed
only a fixed adapter message, elapsed time and pool counts, then was removed.

The first commit, `3b9b935b8`, adds the failing regression before the production change.
It advances only the test's monotonic clock by 150 ms when PostgreSQL delivers a
connection. With the former budget, the real adapter reports
`Database lock acquisition expired`, starting from one idle connection and no waiters.
The loaded regression run failed that test as expected while running alongside
the projection runner tests. This proves the failure can happen without
pool exhaustion or another lock holder. The retained diagnostic logs only that fixed
adapter message and pool counts. It never logs driver errors or command values.

The new budget is one second, matching the shared projection pool's connection wait.
The existing adapter still refuses late acquisition and destroys its connection.
The regression checks a 150 ms delay, refusal after 1,200 ms, sanitised database
errors and preservation of a command's own refusal. Existing staging and cleanup
tests check real lock contention. Lock waiting still precedes history loading and
the short write access check. No access rule, lock identity, retry or sleep changed.

Each repeated run starts these commands together, with `nice -n 10` and
`PG_TEST_URL` pointing to the ready disposable PostgreSQL container:

```sh
npx vitest run libs/models/test/connection-selection.test.ts \
  apps/server/test/connection-selection-change-read.test.ts \
  libs/models/test/connection-stage-lock.test.ts --maxWorkers=2
npx vitest run libs/projections/test/streaming.test.ts \
  libs/projections/test/runner.test.ts --maxWorkers=2
```

The target command includes all 124 affected tests and four new regression cases.
The separate load command has nine tests. Results below include both commands;
time covers the pair. No run is discarded or retried. A different failure remains FAIL, even when later runs pass.

| Run | Target tests | Load tests | Seconds |
| --- | --- | --- | --- |
| 01 | PASS 128/128 | PASS 9/9 | 197.65 |
| 02 | PASS 128/128 | PASS 9/9 | 181.29 |
| 03 | PASS 128/128 | PASS 9/9 | 185.67 |
| 04 | FAIL 125/128 | PASS 9/9 | 203.24 |
| 05 | FAIL 127/128 | PASS 9/9 | 168.27 |
| 06 | FAIL 126/128 | FAIL 8/9 | 145.82 |
| 07 | FAIL 103/128 | PASS 9/9 | 87.06 |
| 08 | PASS 128/128 | PASS 9/9 | 123.62 |
| 09 | PASS 128/128 | PASS 9/9 | 95.44 |
| 10 | PASS 128/128 | PASS 9/9 | 85.13 |
| 11 | PASS 128/128 | PASS 9/9 | 105.08 |
| 12 | PASS 128/128 | PASS 9/9 | 110.35 |
| 13 | PASS 128/128 | PASS 9/9 | 78.56 |
| 14 | PASS 128/128 | PASS 9/9 | 73.38 |
| 15 | PASS 128/128 | PASS 9/9 | 95.19 |
| 16 | PASS 128/128 | PASS 9/9 | 82.78 |
| 17 | PASS 128/128 | PASS 9/9 | 59.28 |
| 18 | PASS 128/128 | PASS 9/9 | 64.91 |
| 19 | PASS 128/128 | PASS 9/9 | 82.67 |
| 20 | PASS 128/128 | PASS 9/9 | 68.94 |
| 21 | PASS 128/128 | PASS 9/9 | 64.68 |
| 22 | PASS 128/128 | PASS 9/9 | 74.73 |
| 23 | PASS 128/128 | PASS 9/9 | 116.70 |
| 24 | PASS 128/128 | PASS 9/9 | 92.68 |
| 25 | PASS 128/128 | PASS 9/9 | 76.13 |
| 26 | PASS 128/128 | PASS 9/9 | 106.07 |
| 27 | PASS 128/128 | PASS 9/9 | 72.82 |
| 28 | PASS 128/128 | PASS 9/9 | 76.62 |
| 29 | PASS 128/128 | PASS 9/9 | 78.50 |
| 30 | PASS 128/128 | PASS 9/9 | 76.94 |

Failure details, grouped by the reported error:

- Run 04, target, 3 test(s): `TimeoutError: timeout`.
- Run 05, target, 1 test(s): `AssertionError: expected 503 to be 200 // Object.is equality`.
- Run 06, target, 1 test(s): `TimeoutError: timeout`.
- Run 06, target, 1 test(s): `Error: expected [Function] to throw error including 'Selection conflict' but got 'timeout'`.
- Run 06, load, 1 test(s): `Error: Test timed out in 30000ms.`.
- Run 07, target, 1 test(s): `TimeoutError: timeout`.
- Run 07, target, 24 test(s): `Error: Connection server unavailable`.

Own checks:

- PASS: full `npm run lint` (28 existing warnings, no errors). Its first attempt found
  an unbound method in the new test helper; binding that method fixed it.
- PASS: full `npm run typecheck`, then the models typecheck after that test-only fix.
- PASS: `npm run check:events` (154 types), `npm run lint:unused` (knip) and
  `npm run lint:changelog`.
- PASS: 641 tests across the lock regression, bearer connections, connection custody
  and `libs/events/test/security-rules.test.ts`. The changed regression passed in that run
  and all 30 repeats, including after the helper binding fix.
- FAIL: the 30-run stress batch. Twenty-six pairs passed; runs 04–07 remain FAIL.
  Every run reported all 128 target/regression tests and nine load tests without skips.
  All four lock regression cases passed in every run. No unexpected
  `Connection coordination unavailable` failure occurred after the production fix.
- NOT RUN: the full root test suite and a fresh-install live journey.

The other failures above remain unresolved. Runs 04 and 06 hit NATS read timeouts.
Run 05 returned 503 where the slow receipt test expected 200; its cause is not proved.
Run 06 also exceeded the PGlite test's 30-second limit. In run 07, a NATS timeout was
followed by 24 `Connection server unavailable` failures. This draft is not source ready.

## Memory withdrawal after completion (P4-15 PR 3g)

`foldMemoryContext` accepts a later invalidation with reason `content_changed`, `expired` or
`access_changed` for an ended context. It retains the ended status, references and accounting. This records evidence
for pending private reply removal only. Later loads remain refused; replay creates no
execution permission. The server invalidation writer verifies the saved cause and permits
one invalidation per context. Other terminal transitions retain their existing refusals.

## Routine dispatch prohibition (P4-24 PR 11a)

Part of #106. `routine-dispatch.ts` reads the trusted conversation creation marker,
validates the exact claim and frozen run, and matches its activation to the allocated
budget root and recorded computer turn. Routine history has a separate ten-second
limit before access starts. `authorityFence` watches no routine or conversation
stream. Later routine checks read only new events and compare exact
positions separately before model admission and final MCP send, including free calls.
Saved Stop, Pause or Retire refuses without `applyRoutineStop`. Missing or mismatched
evidence refuses too. Event-store outages and expired routine read limits return 503
without a refusal header or permit. Ordinary chats keep their existing deadlines.
`RoutineDispatchRefused` preserves HTTP 403, the `x-opencrane-decision: refused`
header and fixed `Routine dispatch refused` message if a later deny-audit append fails
or an earlier audit was already attempted. Other audit failures keep their existing handling.
Model retry handling retains this refusal too, without repeating an uncertain send.
Repeated older completions use `foldRoutineHistory`; they cannot replace the active run.
The guard saves nothing and grants no replay effect. Settlement and uncertain holds
retain their existing rules. No event or public API field or dependency was added.
Company calls, Ask enablement, scheduling and automatic execution remain disabled.

Tests extend the real internal routine admissions in `routine-session.test.ts`, then
use the model decision endpoint and a recording MCP server. They check delayed cleanup,
prohibition during admission and before send, altered evidence and consumed permits.
They also fail the deny audit after a saved owner Stop for both model and free-tool
requests, require 503 for stalled history and failed preparation or confirmation reads,
and keep unrelated routine,
conversation and computer-thread activity arriving throughout dispatch.
Full root suite and fresh-install/live qualification: NOT RUN.

## Company bearer creation (P3-8 PR 4d; Part of #49)

`saveCompanyBearerConnection` supports internal creation and rotation. Authenticated context supplies the
silo and admin custodian. Strict input supplies serverId, connectionId, profileId,
registrationRevision, optInRevision, expectedSequence (zero), changeRef and appendUntil.
Company subjects use `connection-company:<serverId>:<profileId>`; custody has no userId.
The shared profile lock covers history, immutable staging and one conditional append.
History loads before the short membership check. Opt-in and registration positions are
compared separately; the append callback also orders publication against access changes.
One admin permission decision follows preparation, including failed preparation.
`MemberAccessRefused` survives preparation errors and later lock-release failures.
The command captures membership positions before that decision. After staging,
`ownershipWriteAccess` checks those same positions and starts the two-second publication
deadline. It does not ask IAM again. Changed membership still prevents publication.
Exact retries compare the saved data and private material, UID and version. Unknown
publication retains material. Replay preserves silo ownership and custodian metadata.
The result is `saved_unverified`. Company revocation, selection, release,
HTTP routes, routine creation and verified account checks remain unavailable.
Company bearer generations stay outside personal cleanup and private OAuth material reads.
Tests use real NATS, OpenFGA and PostgreSQL with the existing local custody fixture.
Fresh-install and production Kubernetes qualification: NOT RUN.

## Routine removal evidence

`readRoutineRemoval` checks an exact saved member.removed against the occupied run,
its original member admission, owner, revisions and occurrence/activation ordering.
`readRootStopEvidence` also accepts a system access pause with that verified cause.
The cause must precede the pause. Both readers reject changed or foreign evidence;
neither requires the removed member's current IAM or spending rights.
Final decision checks read the routine prohibition before checking access changes,
so the same removal cannot replace that refusal with an ambiguous model retry error.
Budget cleanup and the bridge share this check. The bridge retains its existing
two-second observation limit, including slow evidence reads and completed pending output.

## Routine approval termination evidence

`readRoutineApproval` validates saved evidence only. The original request must precede
its first terminal event and follow the trusted preparation and allocation. Owner rejection
must name the frozen owner; an expiry record must be at or after the saved expiresAt. The
request can be stamped just after the hold starts; at most 15 minutes may remain.
Clock passage alone proves nothing. A saved expiry can follow an unused approval or a
used approval with matching saved proof that nothing was sent. Each use must follow
approval or the owner's saved retry request. Each retry and expiry after use must follow
`connection_refused` or `adapter_dispatch_refused` proof with `not_dispatched`, bound to
that permit, approval, conversation, turn, server and tool. Later proof cannot justify
an earlier expiry. Verification grants no retry authority. Requested, approved or used
records alone, foreign people, requests, turns, routines and silos refuse.
The routine-session tests cover saved expiry after use, owner retry and another unsent
use, including a NATS restart before verification and cold replay of the saved Stop.
`readRootStopEvidence` repeats these checks before budget or bridge cleanup. No approval
read mutates state, opens review prose, reads credentials, wakes or sends work.
Existing routine dispatch checks refuse the saved Stop before cleanup, including free calls.

## Typed memory access refusals (P4-15 PR 3i)

`currentAuthority` reports a confirmed permission denial or a saved inactive assistant
as `AuthorityRefused`. A confirmed denial takes priority over an unavailable permission
result. An unavailable-only result or unapplied relevant receipt remains an ordinary failure.
`loadedMemoryRights` checks
receipts and current permissions before treating missing recorded grants as a denial.
The server shares this check and `prepareMemoryReceipts` for personal withdrawal.
History and receipt preparation finish before the two-second access deadline.
No conversation stream enters that access check. Replay retains ended status and
loaded references after an `access_changed` withdrawal, without granting execution.

`readRoutineApproval` validates saved evidence only. The original request must precede
its first terminal event and follow the trusted preparation and allocation. Owner rejection
must name the frozen owner; an expiry record must be at or after the saved expiresAt. The
request can be stamped just after the hold starts; at most 15 minutes may remain.
Clock passage alone proves nothing. A saved expiry can follow approval if the card was
never used. Requested, approved or used records alone, foreign people, requests, turns,
routines and silos refuse.
`readRootStopEvidence` repeats these checks before budget or bridge cleanup. No approval
read mutates state, opens review prose, reads credentials, wakes or sends work.
Existing routine dispatch checks refuse the saved Stop before cleanup, including free calls.

## Release audit confirmation (P3-8 PR 5a; Part of #49)

`confirmCredentialRelease` is internal and has no route or public package export.
This is the audit-only part of row 5. It accepts a trusted authenticated requester,
saved decision id, strict normal-call binding and trusted `prepareAccess` function.
The function must prepare current dispatch authority after saved evidence loads and
return the original short deadline plus repeatable final checks. Those checks own
requester/assistant rights, active computer/turn/thread, tool policy, approval and
budget hard stops. No production caller supplies them yet. This helper alone is
not a complete authorisation service, and its receipt cannot authorise forwarding.

The saved decision must include the identical `release` binding. Existing decision
writers do not populate it. Legacy decisions and release records cannot confirm.
The helper checks the owner’s assistant consent, exact selected personal profile,
generation, owner, installation,
profile/selection/policy positions, endpoint and account/scope fingerprints. Legacy
bearer profiles without checked identity evidence remain saved_unverified. Their synthetic audit tests do not qualify
account identity or make credentialed tools available. This audit-only helper does not
authorise live forwarding. Company OAuth remains later work.

History loads before the live check. Invalid input, mismatched requester or owner, and
failed history wait for the single permission decision, so removed members and callers
without the required role retain their
`MemberAccessRefused`. The same refusal survives an append failure, including a later
dependency error. Other failures return only `Release unavailable`, without a cause.
One conditional append uses the original decision
id with `:release`, on `credential-<requestId>`. Existing correlation.request links the
decision; correlation.approval preserves approval identity. An ambiguous append returns
only the fixed error. A later call with `action: recover` only reads the original record;
missing or uncertain evidence never causes another append. Exact recovery checks
current positions, access and expiry again. The receipt has only status,
eventId and sequence. It is audit evidence, never a lease or permission to send.

The audit helper reads no custody and starts no network, reaction or spending work.
The private broker described below supplies access-only reads. Tests use real NATS/OpenFGA
and PostgreSQL fixtures. Live qualification and production dispatch integration are NOT RUN.

Dependency-error checks distinguish `Release unavailable` from `MemberAccessRefused`.
After a history outage, a new attempt checks permission again and saves one exact audit.
Append recovery stays read-only.
The [decision request checks](../../docs/process/evidence/p3-8-pr5a-decision-path.md)
record the repeated comparison with main and the retained access-refusal checks.

## Assistant deactivation as routine Stop evidence

`readRoutineDeactivation` validates the occupied run's exact saved assistant settings event.
The event must belong to the same silo and assistant, set `active: false`, and follow due
and admission. Changed definition, schedule or control revisions refuse. The shared
`readRootStopEvidence` accepts this cause only for an access pause with reason
`assistant_inactive`, saved after the cause and naming the occupied occurrence.
Later reactivation cannot erase that evidence. Cleanup still matches the frozen owner,
assistant, payer, conversation and turn to the allocated root. Uncertain holds and full
late settlement remain unchanged. The focused server evidence tests exercise this reader
through `applyRoutineStop`, including disabled and replay calls without writes or dispatch.

## Company bearer rotation (P3-8 PR 4e; Part of #49)

The internal company save accepts strict `action: rotate` input with positive
expectedSequence and expectedGeneration, alongside the existing creation fields.
Creation still requires expectedSequence zero and has no action or generation input.
Trusted context supplies the silo and current admin. Rotation requires the recorded
custodian; another admin cannot take custody through this operation. The installation,
registration, opt-in revision and endpoint must match the saved profile and current
server. The profile lock covers history, staging and one conditional append.

Immutable custody stages N+1 before `connection.refreshed`. Membership positions,
server and opt-in positions, and deadlines are checked after staging. Preparation
failures, including malformed input and invalid credential material, wait behind one
current admin permission decision. Invalid input cannot choose a profile lock or start
staging. An established MemberAccessRefused survives later lock-release failure.
Exact retries compare saved metadata, supplied material and pinned UID/version,
recovering the original receipt
even after another rotation or transport deduplication expiry. A lost stage reply can
recover only when custody recorded the exact identity. A lost unrecorded create reply
still refuses; copied fields cannot prove identity. Unknown append retains both copies.

The pure company fold accepts only ordered, matching creation and rotation records.
Replacements remain saved_unverified and unselected. Replay reads no custody material,
deletes nothing and calls no provider. Company cleanup, transfer, verification,
revocation, disable, routes, selection and use are outside this change.
The real-store/custody tests cover concurrent retries, lost replies, changed bindings,
UID/version mismatch, stale inputs, current admin refusal, staging races and schema
separation. Removed and demoted admin tests require the typed refusal for zero expected
generation, empty material and oversized material. These and current-admin cases require
exactly one permission decision and membership read, no staging or append, and unchanged
unverified company history that personal account use still refuses.
Fresh-install and production Kubernetes qualification: NOT RUN.

## Private single-request credential broker (Part of #49)

`credential-broker.ts` has no public export or route. It takes authenticated request
context and reads the exact saved allowed decision. Concurrent requests on one server
keep separate personal selections, custody reads and release audits, including when
their dispatch admissions overlap. Ownership, selected profile,
verified account, generation and scopes come from saved records. The existing
selection check validates current configuration and tool scopes. The personal broker
still refuses company releases. The separate company audit check verifies its frozen
routine run, explicit company choice, synthetic verified account identity, current
published free Allow rule and exact tool revision. Its trusted caller supplies current computer, turn,
requester/assistant permissions, approval and budget checks through `prepareAccess`.
No production caller supplies this contract yet.

The broker holds the shared profile lock through release confirmation, exact
UID/version custody reads and the private callback. Validation, history and lock
failures wait behind one permission decision. An established MemberAccessRefused
keeps its identity through later audit, expiry and unlock failures. Release audit
confirmation precedes every custody read, so an audit outage reads no material.
A custody failure can leave a saved audit, which grants no retry or resend. A lost lock session refuses the send.
Only the access token reaches that callback. A RAM reference expires within 30 seconds; final authority keeps its original
deadline, capped at two seconds. References are dropped before awaiting the callback.
JavaScript does not guarantee secure erasure, and the callback must not retain material.
The callback is invoked once; failures never grant another invocation. A fresh audit
append is required. Duplicate or unknown append outcomes cannot send. `recover` reads
the original receipt only; restart never rebuilds a lease from that receipt.

Release records prove authorisation, not upstream success. The personal broker added no
public API field; the separate company audit has its own strict release variant. Request
context uses existing audited names and digests. Security rules and
both authority test files remain unchanged. Tests use real NATS/PostgreSQL and the real
custody adapter against a synthetic HTTP transport. A recording HTTPS fixture now also
checks the governed personal path. Replay checks invoke the operator's Node entrypoint
directly and retain their ten-second deadline. The hostname case holds the dispatch
clock so that it reaches certificate verification; separate expiry cases check the limit.
The models process needs
`CONNECTION_CUSTODY_FILE`. OAuth also needs `MCP_OAUTH_CONFIGURATION_FILE`, a JSON
object keyed by server id, reread on each use. Bearer selection instead checks the
saved identity-tool revision and account evidence against the current reviewed policy.
Identity verification and dispatch check encoded text for credentials in the same helper. Identity
subjects containing the key or a continuous part of at least eight characters are
refused before staging or append, including nested URL encoding and base64.
The selected profile, current generation, scope, review and access bind the signed
turn, approval and permit. A
confirmed release
append comes before the allowlisted outbound header. Caller cookies, alternate keys and
profile headers do not reach the tool server. A missing audit or changed access sends
nothing. Dispatch checks later turn and computer activity before reading the credential.
It rechecks loaded memory references and current memory grants during the renewed
two-second access check. A fact forgotten after permit issue refuses release.
The gateway's reply scan is best effort. It checks decoded JSON keys and values,
their joined text, text blocks, serialised JSON and the remote content type. It checks
the full released access token and long continuous parts, including in base64 and
URL-encoded text. A match returns a fixed JSON-RPC error with no upstream data. Other
valid upstream JSON-RPC errors also return that fixed error. The gateway sets its own
content type.

The scan cannot recognise every copied credential. A remote server can arrange
fragments so the scan does not see them together as one long piece. Those fragmented
echoes are an accepted residual risk. The trust boundary is the reviewed,
admin-approved tool server: only that server receives a personal credential, and
only for a call with a current Allow rule or approved Ask.
An uncertain HTTPS result stays unknown and cannot be resent. Company dispatch and
fresh-install provider qualification remain NOT RUN.

The company path uses `routine-company-release.ts` to check a frozen run, current
choice, verified account and free published tool before `confirmCredentialRelease`.
The requested tool needs a configured scope mapping. Every required scope must be
present in both the verified account and the run's saved scope limit. Another usable
tool cannot make the requested tool eligible.
The audit helper then claims one audit. The personal broker still refuses company
decisions. The profile reader is injected; no production company verification
reader or caller is registered.
No company material is read. Company activation and routine execution remain unavailable.
Tests use disposable NATS, PostgreSQL and OpenFGA with synthetic verification.

The company audit now requires one exact owner Ask before claiming a release.
The request, human approval and models use must be the only three saved Ask
events. The request expires within 15 minutes. Its strict routine binding must
match the release and frozen active run. The caller's current access check and
the exact Ask stream position are checked again before the audit append. The
current registered destination, tool revision, catalogue schema and account
profile must still match. An unchanged catalogue check keeps the saved policy
revision valid even though the server stream position advances. A failed read,
extra use or changed field refuses.
No production company sender or custody hand-off is enabled by this check.

## Initial memory permission decisions

The internal initial-load workflow can pass command-owned `AuthorityPermissions` through
`memoryRights` and `prepareLoadedMemory`. It checks each permission once and confirms the
original small access-stream positions after waits. The server establishes saved membership
first. Existing callers retain their original live permission checks. Full conversation
history still loads before the two-second access check.

Read-only initial Memory confirmations reuse that command's checked permissions. They
check the original access positions and current turn activity within the caller's
unchanged deadline. This avoids preparing the same grants again after a Memory record
is saved. Memory writes retain their full permission checks.

`memoryRights` and `loadedMemoryRights` reuse `authorityHistoryReader` across the
MCP and memory `currentAuthority` calls, scope selection and recorded-grant checks
in one snapshot. The reader retains only rows
at the original position and keeps the original deadline. Every authority call still
checks receipts, live permissions, turn activity and changed access positions.
Memory access and scope history use the shared incremental reader. Its saved events
belong to one store and silo. Each access check copies only events at its original
position. This saves repeated broker reads without retaining permission results.
The cache holds at most 64 streams and has a 72 MiB size budget.
A cold catalogue catch-up happens before the short access check; that check reads
policy again and still validates expiry and later changes. The ten-second operation
limit and all shorter caller limits remain in force. Remember reuses its reader
through its confirmations because they keep the same original access check. Correct
and Forget keep their separate history reads at each confirmation. Live
permission checks, watched positions and the original deadline still run each time.
This avoids repeating grant history reads while a signed write is waiting to save.
Remember also reuses its checked tool policy during that original access check.
Every confirmation still checks catalogue expiry and later saved policy changes.
The cache belongs to one `memoryRights` call; another command reads policy again.
Remember uses the shared ten-second preparation and five-second write limits from
`@opencrane/events/memory-recall`. Its gateway, signed pass, backend and final checks
keep the earlier deadline. Other writes retain their two-second limit.

## Unconfirmed routine delivery Stop

`readRootStopEvidence` accepts source `delivery` only when reason is
`start_unconfirmed`, affectedRun matches the occupied occurrence, and cause identifies
an earlier `routine.run_activation_admitted` on the same silo and routine stream.
The saved sender attempt must match the current activation. The existing fold checks
all run identifiers and revisions. Budget and bridge cleanup share this reader.
No current lease or owner permission is needed to remove the cancelled attempt's
permission to run. No allowance or uncertain call is closed by this check.

## Explicit company selection (P3-8 PR 4s; Part of #49)

The server can reuse `companySelectionFacts` with a trusted profile reader for a
routine's post-wake company check. It reads the exact saved company profile, MCP
server, opt-in and OAuth configuration. The server also checks the owner's selected
profile and frozen account and scopes. This exported helper does not release a
credential or grant a tool call. The production reader checks saved account evidence
and exact custody identity, but no live confirmation writer or execution entry uses it.

`changeConnectionSelection` accepts optional `ownerKind: personal | company`. Omission
keeps personal behaviour. Company selection requires current requester membership and
tool rights, current opt-in and a reviewed personal-mode installation. The pure trusted
`CompanyProfileReader` receives saved company history before the short access check.
Its verified result binds silo, server, installation, profile revision, generation,
accountDigest, configurationDigest, actual scopes and expiry. The command needs at least
one enabled reviewed tool with its required scopes, plus the protocol scopes.
The append rechecks profile, opt-in and publication positions and configuration.
Only accountDigest, siloId, generation and ownerKind extend the saved choice.

`readCurrentCompanyProfile` reads only a saved `oauth_confirmed` company record and
checks its exact credential reference, UID and resource version through connection
custody. It returns the saved issuer/subject digest, actual scopes, configuration
digest, expiry and checked custody record version. A missing, changed or failed
custody read refuses without exposing private details. The routine preflight repeats
this read in its guarded check.
No production company OAuth confirmation writer is installed. Bearer saves remain
`saved_unverified` and cannot use this reader. The synthetic reader in
`test/company-selection.test.ts` is test evidence only, not live company activation.
The existing personal dispatch reader refuses company choices, including when a personal
profile has the same id. No broker, custody, sender or routine behaviour changes.
Exact retries recover the original choice after clear or loss of profile eligibility.
Replay uses only saved selection events and grants no tool access.

## Saved child start admission

The internal `POST /child-start` route accepts a signed computer pass and three ids:
conversation, turn and thread. It takes the assistant, computer and generation from the
pass. The models process runs `startRecordedChild` with its single budget actor. That
command verifies the saved computer report and original child intent before allocating or
recovering the root. It checks current model and access records, the exact prepared thread,
remaining root cents and any saved root Stop before saving the computer turn start. The
route returns only the admitted binding. Failures return a fixed unavailable response;
they expose no private input or token. Duplicate commands cannot create a second root or
computer start. The caller may repeat an acknowledgement after a lost reply, while the
computer journal prevents another native start.

## Recording OAuth settings edits

`startOAuthConfigurationChange` saves `mcp.oauth_configuration_recorded` with
`changing` on the tool server stream before the trusted settings writer edits
anything. After that edit, `finishOAuthConfigurationChange` loads the current
strict OAuth settings and saves a `ready` record with their digest. Each command
does one conditional append against the expected tool server position. A failed
start prevents the edit. A failed edit or finish leaves the latest record
`changing`, so company routine preflight refuses. The event carries no client
secret or token. Callers must use both commands around every OAuth scope and
client edit before they install a company sender.

## Stored approval reviews

`readStoredApprovalReview` validates the JSON and review schema in saved approval
content. A malformed stored review refuses reads and decisions as unavailable;
it never becomes a browser input error. Review digests are still checked separately.

## Add-on request commands

`requestAddon` and `decideAddon` make one conditional append to one request
stream. They reuse `activeMember` and its two-second access check. Decisions
need current owner or admin rights. An added decision requires a current tool
review and checks that the tool stream has not moved before append. Each request
has one final decision. Neither command changes grants or tool settings.
