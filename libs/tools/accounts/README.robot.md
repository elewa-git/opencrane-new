# Tool account access

## Account services

[GroupOptions](main/src/options.types.ts) extends the [People options](../../people/groups/src/options.ts)
with optional key handling, OAuth services and a reader for the current configuration.
[Server](../../../apps/server/src/server.ts) supplies those services.
The options describe dependencies only. They grant no access.

Import each operation directly from the package that owns it. The source modules
for loading a profile and preparing a revocation remain private. Use
`@opencrane/tools-accounts-profiles-admin` for the [administrator check](profiles/admin/README.md)
and `@opencrane/tools-accounts-oauth-revocation` for the signed-in member's
[disconnect request](oauth/revocation/README.md).

| Caller | Imports | Package guides |
| --- | --- | --- |
| Server routes | `@opencrane/tools-accounts/options`, `@opencrane/tools-accounts-profiles-admin/list`, `@opencrane/tools-accounts-profiles-admin/disable`, `@opencrane/tools-accounts-profiles-personal/profile`, `@opencrane/tools-accounts-profiles-personal/change`, `@opencrane/tools-accounts-profiles-personal/selection` | [Main](main/README.md), [admin profiles](profiles/admin/README.md), [personal profiles](profiles/personal/README.md) |
| Company account checks | `@opencrane/tools-accounts-company/profile`, `@opencrane/tools-accounts-company/opt-in` | [Company](company/README.md) |
| Server startup and sign-in | `@opencrane/tools-accounts-oauth-settings/file`, `@opencrane/tools-accounts-oauth-settings/callback`, `@opencrane/tools-accounts-oauth-settings/change`, `@opencrane/tools-accounts-oauth-consent`, `@opencrane/tools-accounts-oauth-context/types`, `@opencrane/tools-accounts-oauth-context/handoff` | [Settings](oauth/settings/README.md), [consent](oauth/consent/README.md), [context](oauth/context/README.md) |
| [Account setup](../account-setup/README.md) | `@opencrane/tools-accounts-personal/refresh`, `@opencrane/tools-accounts/options` | [Personal](personal/README.md), [main](main/README.md) |
| Agent Gateway dispatch | `@opencrane/tools-accounts-oauth-settings/file`, `@opencrane/tools-accounts-personal/refresh`, `@opencrane/tools-accounts-personal/setup`, `@opencrane/tools-accounts/options` | [Settings](oauth/settings/README.md), [personal](personal/README.md), [main](main/README.md) |
| Account setup and chat notices | `@opencrane/tools-accounts-personal/setup`, `@opencrane/tools-accounts-personal/needs` | [Personal](personal/README.md) |
| Chat bridge | `@opencrane/tools-accounts/prepare-oauth-tool-servers` | [Main](main/README.md) |
| Ops worker | `@opencrane/tools-accounts-maintenance/cleanup`, `@opencrane/tools-accounts-maintenance/scan` | [Maintenance](maintenance/README.md) |

## Saving a personal key

Server calls [Personal keys](../credentials/personal/README.robot.md) directly.
[AccountRouteOptions](main/src/options.types.ts) combines the two sign-in methods
when Server registers the routes. The key route takes `PersonalKeyOptions`.
It can verify a submission and call `stage` on the store. It cannot read a saved
key through that interface. Only `PersonalOAuthOptions` supplies sign-in operations
to the OAuth routes. The `GroupOptions` and `ConnectionSetup` types let readers
check whether each service has a profile lock without exposing either store.
[Server](../../../apps/server/src/runtime/account-settings.ts) selects the methods
when registering each route. [Setup](personal/src/personal-connection-setup.ts) also selects
the lock and configuration checks explicitly.
These restrictions do not isolate processes or change storage.

## Failed provider sign-in

The start, callback, exchange and confirmation handlers use
[the private failure schema](oauth/start/src/oauth-failure.ts). The public status stays
`unknown`. Only the handler can inspect the non-enumerable cause. If a provider
rejects with a value other than an error, the handler keeps that value as the cause
of a private error with a fixed message. Do not log the raw value.

## Personal profiles

[readOwnConnectionList](profiles/admin/src/profile-list.ts) returns at most 50 profiles per page.
The [profile index](../../projections/connections/profiles/README.robot.md)
supplies identifiers in creation order. The reader checks its position and
rebuild generation with the worker's
[checkpoint name](../../projections/connections/profiles/src/checkpoint.ts).
[Pagination](../../projections/pagination/README.robot.md) checks the signed
position before the reader compares the saved generation with this checkpoint.
A new profile missing from the index stops the page.
The profile list and key settings use `readSelectionHistory` for a single member
and server. The caller supplies the existing deadline. Reading this stream grants
no access. Each caller checks current access before revealing a choice or revision.
[Selection history](../credentials/history/src/selection.ts) identifies the saved choice.
Tools reads profile metadata. People checks current
membership once after preparation, including for failed or empty pages.
The [Server route](../../../apps/server/src/integrations/profiles/profile-list-route.ts)
returns 403 on refusal, 409 when the member needs to restart paging, and 503 on
dependency failure. The [profile tests](../../../apps/server/test/connections/profiles/connection-profile-list.test.ts)
use local NATS, PostgreSQL and OpenFGA.

[personalConnectionMethod](personal/src/personal-connection-setup.ts) checks settings for
that server and connection without contacting the provider. Missing OAuth
settings can allow a key when key storage is available. Broken settings, a
different callback or an unavailable OAuth service cannot trigger a key prompt.
[Server](../../../apps/server/src/integrations/access/my-tools.ts) uses the same check as
the [chat hints](personal/src/personal-connection-needs.ts).

## Missing accounts in chat

[Server](../../../apps/server/src/integrations/access/personal-needs-route.ts) resolves the
requester from the current session. [personalConnectionNeeds](personal/src/personal-connection-needs.ts)
reads up to 32 server ids from PostgreSQL with a ten-second deadline.
The [turn readers](../offers/src/turn-tool-readers.ts) include expired
OAuth selections. The [turn builder](../offers/src/turn-tools.ts) reports
only missing connections for otherwise eligible tools.

An unavailable selection configuration marks that service as `setup_required`.
An assistant without consent can receive a separate notice only when sign-in
is available. Always check active membership before returning, even on failure.
Only the chat reader and its [setup tests](../../../apps/server/test/connections/profiles/personal-connection-setup.test.ts)
can import the [individual check](personal/src/personal-connection-hint.ts). The tests use
`@opencrane/tools-accounts-personal/testing/hint`. Other callers must use
`@opencrane/tools-accounts-personal/needs` for the membership check.
The [notice tests](../../../apps/server/test/connections/credentials/personal-key-notice.test.ts) and
[consent tests](../../../apps/server/test/connections/credentials/personal-key-consent.test.ts)
exercise the shared reader.

## Own saved profile metadata

The [Server routes](../../../apps/server/src/integrations/profiles/profile-routes.ts) supply
the signed-in member and the requested profile.
The [profile tests](../../../apps/server/test/connections/access/connection-profile-read.test.ts) use
local NATS and OpenFGA. Use the [account checks](../credentials/profiles/README.robot.md#identity)
for the saved activation and [profile history](../credentials/history/README.robot.md)
to replay its changes. The [Models readers](../../models/main/src/README.robot.md#shared-account-checks)
check the registered server.

`readOwnConnectionProfile` accepts the authenticated member separately from strict
server/profile input. It loads exact profile, member/server control and server histories
under one ten-second history deadline, then calls `readActiveMember` once. Failed and
missing loads still check membership. No write deadline or conversation stream is used.
It reuses `foldConnection` and `connectionServer` and selects only safe output fields.
Unchecked bearer saves remain `saved_unverified`. Identity-checked bearer metadata is
`verified`, with the account label visible only to its owner. An admin block is reported
separately and prevents use. Revoked profiles return unavailable with no generation.
The server must match the saved installation and endpoint. Its reviewed catalogue
must still be current and published. A call also needs a selected, verified
profile and its own access and credential checks.
Any control record blocks use, as in bearer saves and selection. Reads have no custody,
provider, selection, append, wake or release dependency, and never choose another profile.

## Personal connection list metadata

The internal `loadPersonalProfileMetadata` supplies the same exact profile, control and server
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
malformed records return unknown. Missing evidence never permits a resend.
Receipts describe local changes only. Current metadata has its own reader, and upstream
identity status reflects the original saved verification. No custody, provider, append,
selection or release is involved in reading the receipt.

## Original personal account selection receipts

`readOwnSelectionChange` takes the authenticated member separately from strict server/change
input. It reads only `connection-selection-<member>-<server>` under a ten-second deadline,
then checks current membership once, including after missing or failed history.
It reuses selection payload and identity validation. Every record must match the exact
silo, stream, source, human principal, user and server, with a derived event id and the
preceding expected position. Repeated references and malformed history never confirm.
The receipt describes the original select or clear, with its event id, time and position.
Only select includes the original profile id and revision. Current tool access and profile
usability are separate. Rotation, revocation and admin blocks cannot rewrite the receipt.
No custody, provider, append or release work occurs in this reader.
The selection POST calls the exported checked command separately.

## Admin personal profile metadata

[Read the profile](profiles/admin/src/admin-profile.ts) through `@opencrane/tools-accounts-profiles-admin`.
Use `@opencrane/tools-accounts-oauth-revocation` for the [authorised command](oauth/revocation/src/revoke-account.ts).
The [history reader](profiles/admin/src/connection-profile-admin-read.ts) is internal because
it runs before the caller checks the current administrator.

`readAdminConnectionProfile` accepts the authenticated actor separately from strict
user/server/profile input. It reads exactly the profile, member/server control and server
histories under one ten-second deadline, then calls `readActiveMember` once for admin
access. Missing and failed loads still check current access. Refusal takes precedence.
It uses no write check, stream-position polling or conversation history.

The profile and server histories determine current status. The reader must find
a valid original personal activation. OAuth needs its valid start,
claim and creation history. The first event alone cannot confirm activation.
The reader returns no details for a company profile, an incomplete legacy
record or a history that belongs to a different member from the one requested.
Rotation and revocation preserve the exact profile sequence. A block for the
member and server covers replacement profiles too. A verified account shows
its status without the account label.
`callsAvailable` stays false.
No custody, provider, append, selection or release operation runs. Mutations and
projections are outside this read.

`readAdminDisableChange` checks the original disable reference on the member/server
control stream. It loads profile and control history under one ten-second deadline,
then checks current admin membership and OpenFGA once. Only the original actor can
confirm an exact saved event. A missing or unproved event returns unknown.
A failed history read returns unavailable after the access decision. The reply
includes the original id, time and sequence, the current control revision,
block and profile status.
It neither appends nor reads credential material.

## Personal renewal

[prepareOAuthToolServers](main/src/prepare-oauth-tool-servers.ts) accepts
the servers, requester id and an optional renewal operation supplied by the caller.
It keeps the original order, logs failures and omits only the affected servers.
The remaining entries still require the normal access checks. Renewal takes
place outside the one-second tool read limit in the server.
See the [bridge tests](../../../apps/server/test/conversations/turns/tools/bridge-turn-tools.test.ts).

## Company account choice

The [Server route](../../../apps/server/src/integrations/company/company-opt-in-write.ts)
checks the origin, path, query and body before calling the
[command](company/src/company-opt-in.ts). [Models](../credentials/company/src/company-opt-in-fold.ts)
supplies the same identity and subject checks used when replaying saved choices.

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
The receipt records `enabled`, `sequence` and `changeRef`. It confirms a saved choice.
It grants no permission to use the account or release credentials.

The [command tests](../../../tests/integration/models/accounts/test/company-opt-in.test.ts) and
[route tests](../../../apps/server/test/routines/delivery/company-opt-in-write.test.ts) cover changed
admin access, conflicting retries and a new installation of the server.
Use the [Models test services](../../models/main/README.robot.md#run-and-test).

## Company profiles

[readCurrentCompanyProfile](company/src/company-profile-reader.ts) uses the
[company account history](../credentials/company/src/company-bearer.ts) and the
credential reader supplied by [Secrets](../../secrets/main/README.md).
An absent credential or a different account fails with the same message.

## Sign-in settings

[oauthConfigurationFromFile](oauth/settings/src/oauth-configuration-file.ts) reads the
operator's file for each check. An absent server entry returns `undefined`.
A missing file, unreadable file or invalid configuration reports unavailable.

## Recording OAuth settings edits

[Settings commands](oauth/settings/src/oauth-configuration-change.ts) use the digest from Models.
`startOAuthConfigurationChange` saves `mcp.oauth_configuration_recorded` with
`changing` on the tool server stream before the trusted settings writer edits
anything. After that edit, `finishOAuthConfigurationChange` loads the current
strict OAuth settings and saves a `ready` record with their digest. Each command
does one conditional append against the expected tool server position. A failed
start prevents the edit. A failed edit or finish leaves the latest record
`changing`, so company routine preflight refuses. The event carries no client
secret or token. Callers must use both commands around every OAuth scope and
client edit before they install a company sender.

## OAuth callback

[Server](../../../apps/server/src/integrations/personal/personal-oauth-context.ts)
encrypts and reads the consent cookie with `personalOAuthHandoffSchema`.
The [validator](oauth/context/src/personal-oauth-handoff.validator.ts) accepts the session,
account input, selection revision and optional cancellation flag.
Server compares the current silo, member and session digest with that saved session.
It checks the server and profile separately when the member submits a change.
The [types](oauth/context/src/personal-oauth-context.types.ts) keep the request separate
from the trusted configuration loader and custody service.

[personalOAuthCallbackPath](oauth/settings/src/callback-path.ts) is the path shared by
[Server](../../../apps/server/src/server.ts), the [OAuth routes](../../../apps/server/src/integrations/personal/personal-oauth-routes.ts)
and the check for an available sign-in method. The path alone cannot validate a callback.
Server still reads the session and the saved handoff. The
[sign-in code](oauth/consent/src/personal-oauth-actions.ts) checks
for an earlier receipt before attempting the exchange. A recovered reply still needs
its original verified account. Run `nice -n 10 npx vitest run apps/server/test/connections/oauth/personal-oauth-recovery.test.ts`
to check refusals and recovery.

## Private callback claim

[Server](../../../apps/server/src/integrations/personal/personal-oauth-routes.ts)
supplies the current session, configuration loader and custody service.
[Tools](oauth/consent/src/personal-oauth-actions.ts) uses
[claimPersonalOAuthCallback](oauth/start/src/oauth-callback.ts) to check the reply. The input names the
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
The exchange worker consumes this live result once before any guarded exchange.
Replay has no registered reaction and never reads custody. Activation and selection remain
separate commands. Normal fixture tests cover races, refusals and non-disclosure.
Live provider and fresh-install qualification: NOT RUN.

## One private provider send

[exchangePersonalOAuth](oauth/consent/src/oauth-worker.ts) runs inside
[finishPersonalOAuth](oauth/consent/src/personal-oauth-actions.ts).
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
Server calls the [confirmation](oauth/consent/src/oauth-confirmation.ts) separately from the exchange.

## First OAuth account confirmation

[confirmPersonalOAuth](oauth/consent/src/oauth-confirmation.ts) checks for an existing
activation first. A new activation needs a privately verified identity.
It has no replay reaction.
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
The [personal OAuth API](../../../docs/api/personal-oauth.md) supplies browser consent,
account selection and local revoke.

## Private company OAuth preparation

[prepareCompanyOAuthAttempt](company/src/company-oauth.ts) has no application caller.
Only the [custody test](../../../tests/integration/models/credential-custody/test/connection-custody.test.ts) imports it through
`@opencrane/tools-accounts-company/testing/preparation`. The dependency checks block
product imports, including through the published test path.
Trusted context supplies the silo and admin custodian; strict input names a new profile,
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
release occurs. There is no company confirmation route.
Fresh-install and live provider qualification: NOT RUN.

## Local OAuth revocation

The authenticated [profile route](../../../apps/server/src/integrations/profiles/profile-revoke-route.ts)
asks [revokePersonalOAuth](oauth/revocation/src/revoke-account.ts) to disconnect an account locally.
It records the change under the profile lock. A member can disconnect their own
profile. Admin access does not let anyone revoke a different member’s account.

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

There is no automatic provider revocation after this command.

## Provider revocation and token retirement

Only the [custody test](../../../tests/integration/models/credential-custody/test/connection-custody.test.ts)
calls [finishPersonalOAuthRevoke](oauth/revocation/src/oauth-revoke-worker.ts) through
`@opencrane/tools-accounts-oauth-revocation/testing/worker`. Both [dependency checks](../../../.dependency-cruiser.cjs)
limit the worker to this test. No HTTP route, background process or
event replay calls it. Tests supply the silo and original request after local revocation.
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
Neither result is a member-facing receipt. [Token lookup](oauth/revocation/src/oauth-revoke-material.ts)
is private to the worker. Neither the runtime nor test entry point exports it.

## Saving an OAuth refresh

The [renewal command](oauth/renewal/src/oauth-refresh-save.ts) calls the
existing one-send worker and uses only its private, verified evidence. The profile lock
covers duplicate receipt recovery, staging and one conditional `connection.refreshed`
append. Publication checks current membership, profile, configuration, server policy,
admin block, claim deadline and reply expiry. Private reads precede short access checks.

Pass `PersonalOAuthRefreshOptions` from `@opencrane/tools-accounts/options`
to `personalOAuthRefresh` from `@opencrane/tools-accounts-personal/refresh`.
Supply the event operations, permission binding, profile lock, custody and
provider settings reader. Only the remote network client is optional.

At startup, [Server](../../../apps/server/src/main.ts) and
[the private launcher](../../../apps/server/src/models-main.ts) select
`renewalStore` from [account setup](personal/src/personal-connection-setup.ts).
Keep one object for the worker so account reads share the same cache.
Use the existing store clock and bind `readStream`, `head` and `append` to
the original store. These methods read saved account and membership changes,
confirm current positions and save a conditional renewal. Do not pass
the NATS client, stream managers, subscriptions or single-event lookup.

The sign-in route's store interface covers consent attempts, one send claim
and staging the verified result. Renewal has a separate interface. Its worker
can read the exact refresh token. When saving a replacement, it can read the
old generation through `readRevocationMaterial` to retain the previous access
token until expiry. Neither interface supplies the broker's `readAccessMaterial`.

[Renewal setup](personal/src/oauth-refresh-runtime.ts) binds the following credential
methods once when Server or Gateway creates the worker. It checks availability
with `hasRefreshMaterial`, reads with `readRefreshMaterial` and claims the send
with `claimSend`. It uses `stage`, `recover` and `readAttempt` for the reply.
Preserving the earlier token and removing its old copy require
`readRevocationMaterial` and `retire`. Both the pool and the session held during
preparation supply only their bound `lock` method. The original processes still
open the same store at startup.

Use [`selectionSubject`](../credentials/history/src/selection.ts) for the choice
and [`profileSubject`](../credentials/history/src/personal.ts) for the saved
profile. The caller reads both through the existing incremental stream reader. It checks the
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

## One private OAuth refresh send

The [exchange worker](oauth/renewal/src/oauth-refresh-worker.ts) has no HTTP route or replay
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

The worker appends no event. Saving a replacement account is a separate step.

## Internal OAuth refresh claim

[claimPersonalOAuthRefresh](oauth/renewal/src/oauth-refresh.ts) claims an existing attempt once.
The profile lock covers history, exact private generation checks,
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

The consent worker cannot consume refresh claims.

## Internal OAuth refresh start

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

[Server](../../../apps/server/src/main.ts) constructs
[personalOAuthRefresh](personal/src/oauth-refresh-runtime.ts) for the chat bridge.
[Agent Gateway](../../../apps/agent-gateway/src/credentials/personal-dispatch.ts)
constructs the same operation for personal tool calls. Both receive the original
event clock and only the operations needed to read a stream, check its current
position and append conditionally.
[Renewal tests](oauth/renewal/test/README.md) check each operation using the shared
[credential fixtures](../../../tests/fixtures/credentials/README.md). Revocation
tests import only their synthetic setup via `@opencrane/tools-accounts-oauth-renewal/testing`.
This entry excludes raw token readers and production code cannot import it.

The package exceeds five files. The renewal worker stays beside revocation because
both check a recovered reply against its original claim. Moving only renewal would
make the packages depend on one another. The tests share setup and the compiler
checks both the renewal cases and their fixtures. Check the
[turn tests](../../../apps/server/test/connections/oauth/refresh/personal-oauth-refresh.test.ts) and
[credential tests](../../../tests/integration/models/credential-custody/test/connection-custody.test.ts).

## Signed identity from private custody

[Identity verification](oauth/identity/src/oauth-identity.ts) checks the identity in the exact saved response using installed
MIT-licensed `jose`. The shared credential filter rejects account subjects and scopes
that copy access, refresh or ID tokens, including encoded text and copied fragments.
These public fields are checked before account confirmation can save an event.
Trusted operator configuration may supply `identityVerification`:
`algorithm: RS256` and `publicKey`, a PEM SPKI public key of at most 8,192 characters.
The full configuration already enters the consent attempt digest. Changing the key,
algorithm or another setting invalidates that attempt. No discovery or key URL is fetched.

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

[The identity tests](oauth/identity/test/oauth-identity.test.ts) cover signatures, claims, algorithms, authorised party, legacy
attempts and safe errors. `connection-custody.test.ts` uses the real callback/exchange
with a signed local provider, exact recovery, nonce privacy and final-read faults.
Each consent test uses a separate server record so its history does not include earlier cases.

## Private provider transport

The [transport](oauth/provider/src/oauth-exchange.ts) has no package export or HTTP route.
The consent, renewal and revocation workers supply each request’s private fields.
Replay cannot invoke the transport through an event registration.

`oauthProviderTransport(configuration, network?)` copies trusted operator settings for
an exact HTTPS endpoint and client id. A token request also needs the redirect URI.
The worker supplies the private code and verifier, refresh token or revocation token
and hint, plus a cancellation signal. On consent and renewal it rechecks access
after DNS resolution. Request input cannot choose an endpoint or add form fields.
[Isolation](../../isolation/README.robot.md#remote-https-requests) checks every resolved address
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

For a token request the private Buffer contains the exact response bytes after UTF-8,
JSON and Bearer token checks. Only recognised fields pass to the account checks.
Provider extensions stay in the private bytes. This Buffer must never reach an API
or event. A successful revocation returns an empty Buffer. This adapter records no
profile and grants no permission. The worker prevents repeated sends.

[The exchange test](oauth/provider/test/oauth-exchange.test.ts) uses a recording local TLS provider to check the form, PKCE/client/
redirect refusals, exact private bytes, fixed configuration, TLS, address pinning, mixed
public/private DNS, rebinding, redirects, invalid and oversized responses, unfinished
replies, deadlines and cancellation.

## Preparing a private sign-in request

[prepareOAuthAttempt](oauth/start/src/oauth-attempt.ts) prepares one request.
The caller supplies trusted session details and previously loaded server history. Preparation checks the
personal remote server, exact endpoint digest and accepted published tool rules against operator
configuration. Personal consent survives an unchanged recovery; real policy edits require new
settings. It accepts exact HTTPS issuer and consent URLs. Callback URLs also allow HTTP
on exact `127.0.0.1` with an explicit port for local browser tests. [Address checks](oauth/provider/src/oauth-redirect.ts) refuse credentials,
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
no state or verifier.

[Tool credentials](../credentials/oauth/src/oauth-configuration.ts) checks the configured
scope format. Registration checks supply the same [endpoint digest](../credentials/registration/src/server.ts)
used for a saved selection. Only Tools checks which permissions to request.
The [attempt entry](oauth/start/src/oauth-attempt.ts) lets the
[custody tests](../../../tests/integration/models/credential-custody/test/connection-custody.test.ts) call preparation
directly.
Run `nice -n 10 npx vitest run tests/integration/models/credential-custody/test/connection-custody.test.ts -t 'prepares OAuth scopes'`
with the [Models test services](../../models/main/README.robot.md#run-and-test).

## Personal sign-in request

[Sign-in preparation](oauth/start/src/oauth-start.ts) supplies `startPersonalOAuth` for new personal profiles only.
The [personal OAuth API](../../../docs/api/personal-oauth.md) calls
[beginPersonalOAuth](oauth/consent/src/personal-oauth-actions.ts) to check the return address
and start consent. `finishPersonalOAuth` checks the caller and any callback,
then recovers a saved activation before exchanging a code.
Only after confirmation does it save the account choice.
`personalOAuthStatus` requires a current grant and the same selected profile.
`cancelPersonalOAuth` checks the provider’s cancellation against the original attempt.
The [custody tests](../../../tests/integration/models/credential-custody/test/connection-custody.test.ts) exercise the individual steps.
Their [exchange](oauth/consent/src/oauth-worker.ts) and [confirmation](oauth/consent/src/oauth-confirmation.ts)
imports use separate testing entries that production code must not import.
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
unchanged. Replay cannot read private credentials or return a URL.

`connection-custody.test.ts` covers real custody, NATS, PostgreSQL locks and OpenFGA, including
concurrent starts, lost replies, changed bindings and changes while dependencies are awaited.
Member removal or server withdrawal before publication leaves zero consent events. Changes
to configuration, profile or server during the final membership read return no link. Removal
and admin disable during configuration loading still refuse; unrelated activity still passes.

## Checking a private credential

[reconcileConnectionStage](maintenance/src/connection-reconciliation.ts) checks a private copy
supplied by a live scan or cleanup job. Never accept this input from a browser.
The result is `retained`, `deleted` or `absent`. No provider call is required.
Company credentials stay in storage. The worker also keeps OAuth credentials for
[provider revocation](#provider-revocation-and-token-retirement). Only an
[expired access copy](oauth/retention/src/oauth-access-expiry.ts) matching a saved
generation and its expiry can be retired here.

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

## Bounded connection maintenance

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

## Automatic connection cleanup

[Ops](../../../apps/ops/src/worker.ts) registers the
[cleanup job](maintenance/src/connection-cleanup.ts) through Handlers.
`connectionCleanupHandler` registers
[`HandlerQueue.CleanupConnection`](../../events/main/src/handlers.ts) for saved
owner revocations and bearer rotations. [Credential status](../../secrets/stages/src/connection-custody-values.ts)
distinguishes a missing copy from a failed read. The handler and scheduled scan
allow ten seconds per history read or closure append.
It verifies the exact trigger against profile history and sends each superseded saved
activation to `reconcileConnectionStage`. It never calls the provider or releases material.
A confirmed activation occupies its append position, so its superseded material can be
removed before its original deadline. Unconfirmed stages still require the existing
expiry and conflicting-append proof. An absent saved generation makes duplicate delivery harmless.

The handler receives the root PostgreSQL `Db`, not the queue transaction. Cleanup holds
`withConnectionStage` from its fresh history read through recovery and exact deletion.
Retaining an earlier copy causes a fixed error. The queue can retry without exposing
private details. The scan can remove the copy later without clearing the failed job.

## Scheduled connection scans

[Ops](../../../apps/ops/README.robot.md#scheduled-private-connection-maintenance)
starts the [scan](maintenance/src/connection-scan.ts) only when private storage is configured.
`scanConnections` receives the silo, stop signal and logger together in
[`ConnectionScanOptions`](main/src/options.types.ts). Every page uses the same silo.
It runs one pass at startup, then on a fixed 15-minute timer. Tests pass
shorter intervals. Pages run sequentially to the end; ticks during work are skipped.
An unknown page waits for the next tick with the same private continuation. A second
consecutive unknown page discards that continuation and the next tick starts from the first page.
A successful page clears the consecutive-unknown state.
Abort stops further list requests and waits for the current bounded page to finish.
Logs contain fixed text and examined/deleted counts only; the loop returns no page data.
[Ops](../../../apps/ops/src/worker/connection-maintenance.ts) binds `recover`, `remove`
and `retire` to one private store for both jobs. Only the scan receives `candidates`.
Neither job receives the keyring or a credential reader. The scan starts after
subscription checks. Replay never starts the loop.

The [custody tests](../../../tests/integration/models/credential-custody/test/connection-custody.test.ts)
and [key tests](../../../tests/integration/models/credential-custody/test/bearer-connections.test.ts)
use the test entry point `@opencrane/tools-accounts-maintenance/testing/reconciliation`
for individual stages and pages. The dependency checks limit the source to
these tests, the cleanup handler and the scanner.
Use the [Models test services](../../models/main/README.robot.md#run-and-test).
The [worker tests](../../../apps/ops/test/workers/dispatch/worker-subscriptions.test.ts)
check startup and shutdown when scanning is enabled.
