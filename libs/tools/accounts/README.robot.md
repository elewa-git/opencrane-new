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
Server still reads the session and the saved handoff.
