# Tool account access

## Account services

[GroupOptions](src/options.ts) extends the [People options](../../people/main/src/membership/groups/options.ts)
with optional key handling, OAuth services and a reader for the current configuration.
[Server](../../../apps/server/src/server.ts) supplies those services.
The options describe dependencies only. They grant no access.

## Saving a personal key

[savePersonalKey](src/personal/personal-key-save.ts) takes the authenticated member
separately from `PersonalKeySaveInput`. Its `PersonalKeyDependencies` supply the
storage operation, database lock and optional network transport. The
[Server route](../../../apps/server/src/integrations/personal-key-routes.ts)
supplies those services. Models holds the profile lock for the save.
Verify current member and server access before calling `verifyBearerIdentity`.
The only permitted identity tool is the read-only tool selected by the admin.
After Secrets stores the key, check access again. A lost grant prevents the
[connection command](../../models/main/src/bearer-connections.ts) from recording an active key.
The [personal key tests](../../../apps/server/test/personal-key-turn.test.ts)
cover revocation during storage and at the append.

## Personal profiles

[readOwnConnectionList](src/profile-list.ts) returns at most 50 profiles per page.
PostgreSQL supplies the references. A new profile missing from the index stops the page.
Models supplies the saved selection. Tools reads profile metadata. People checks current
membership once after preparation, including for failed or empty pages.
The [Server route](../../../apps/server/src/integrations/profile-list-route.ts)
returns 403 on refusal, 409 when the member needs to restart paging, and 503 on
dependency failure. The [profile tests](../../../apps/server/test/connection-profile-list.test.ts)
use local NATS, PostgreSQL and OpenFGA.

[personalConnectionMethod](src/personal-connection-setup.ts) checks settings for
that server and connection without contacting the provider. Missing OAuth
settings can allow a key when key storage is available. Broken settings, a
different callback or an unavailable OAuth service cannot trigger a key prompt.
[Server](../../../apps/server/src/integrations/my-tools.ts) uses the same check as
the [chat hints](../../../apps/server/src/chat/personal-connection-needs.ts).

## Own saved profile metadata

The [Server routes](../../../apps/server/src/integrations/profile-routes.ts) supply
the signed-in member and the requested profile.
The [profile tests](../../../apps/server/test/connection-profile-read.test.ts) use
local NATS and OpenFGA. The [shared checks in Models](../../models/main/src/README.robot.md#shared-account-checks)
interpret saved events for both reads and writes.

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

[prepareOAuthToolServers](src/prepare-oauth-tool-servers.ts) accepts
the servers, requester id and an optional renewal operation supplied by the caller.
It keeps the original order, logs failures and omits only the affected servers.
The remaining entries still require the normal access checks. Renewal takes
place outside the one-second tool read limit in the server.
See the [bridge tests](../../../apps/server/test/bridge-turn-tools.test.ts).

## Company profiles

[readCurrentCompanyProfile](src/company/company-profile-reader.ts) uses the
[company account history](../../models/main/src/company-bearer.ts) and the
credential reader supplied by [Secrets](../../secrets/main/README.md).
An absent credential or a different account fails with the same message.

## Sign-in settings

[oauthConfigurationFromFile](src/release/oauth-configuration-file.ts) reads the
operator's file for each check. An absent server entry returns `undefined`.
A missing file, unreadable file or invalid configuration reports unavailable.

## Recording OAuth settings edits

[Settings commands](src/oauth/oauth-configuration-change.ts) use the digest from Models.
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

[personalOAuthCallbackPath](src/oauth/callback-path.ts) is the path shared by
[Server](../../../apps/server/src/server.ts), the [OAuth routes](../../../apps/server/src/integrations/personal-oauth-routes.ts)
and the check for an available sign-in method. The path alone cannot validate a callback.
Server still reads the session and the saved handoff. The
[sign-in code](../../../apps/server/src/integrations/personal-oauth-actions.ts) checks
for an earlier receipt before attempting the exchange. A recovered reply still needs
its original verified account. Run `nice -n 10 npx vitest run apps/server/test/personal-oauth-recovery.test.ts`
to check refusals and recovery.

## Private callback claim

[The callback](src/oauth/oauth-callback.ts) supplies `claimPersonalOAuthCallback` for authenticated server code. That code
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
The exchange worker consumes this live result once before any guarded exchange.
Replay has no registered reaction and never reads custody. Activation and selection remain
separate commands. Normal fixture tests cover races, refusals and non-disclosure.
Live provider and fresh-install qualification: NOT RUN.

## One private provider send

[exchangePersonalOAuth](src/oauth/oauth-worker.ts) is exported for the authenticated personal sign-in process.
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
Server calls the [confirmation](src/oauth/oauth-confirmation.ts) separately from the exchange.

## First OAuth account confirmation

[confirmPersonalOAuth](src/oauth/oauth-confirmation.ts) is called by the authenticated personal sign-in routes after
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
The [personal OAuth API](../../../docs/api/personal-oauth.md) supplies browser consent,
account selection and local revoke.

## Private company OAuth preparation

[prepareCompanyOAuthAttempt](src/company/company-oauth.ts) has no application caller.
Only the [custody test](../../models/main/test/connection-custody.test.ts) imports it through
`@opencrane/tools-accounts/testing/company`. Product source cannot import the test directory.
The [package build](../../../.dockerignore) excludes that directory from its context.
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
