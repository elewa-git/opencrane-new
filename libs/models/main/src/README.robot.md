# Tool account contracts

For people, read [README.md](README.md) first.
See the [Models contracts](../README.robot.md) for related topics and [test setup](../README.robot.md#run-and-test).

- For a connection that cannot renew, check [refresh storage](#saving-an-oauth-refresh-part-of-50)
  and [provider revocation](#provider-revocation-and-token-retirement-part-of-50).
- For a missing account, check [personal profiles](#own-saved-profile-metadata)
  and [company access](#company-account-opt-in-p3-8-pr-4b-part-of-49).
- For a retained credential, check [cleanup](#automatic-connection-cleanup)
  and [scheduled scans](#scheduled-connection-scans-p3-8-pr-3f-part-of-49).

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
The [personal OAuth API](../../../../docs/api/personal-oauth.md) supplies browser consent,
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
The [personal OAuth API](../../../../docs/api/personal-oauth.md) calls the existing start,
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
Earlier preparation-only checks are in the [receipt](../../../../docs/process/p3-9-pr8a/receipt.md).

## Private connection custody (P3-8 PR 1)

Models uses `@opencrane/secrets` for [private storage and recovery](../../../secrets/main/README.robot.md).
Models still checks access and selects the credential. The storage journal cannot
activate a connection. An absent Kubernetes object never proves that activation
failed. The candidate reconciler requires a conflicting profile event to prevent
late appends before cleanup.

Tests use synthetic material and a local HTTP fixture. Live Kubernetes,
custody-only namespace permissions, encryption at rest, backups, restore, power-loss and
fresh-install journeys remain NOT RUN. See the [connection design](../../../../docs/specs/phase-3/p3-8-p3-9-personal-connections.md).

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
  libs/models/main/test/connection-custody.test.ts --maxWorkers=1 \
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

## Verified personal bearer keys

The [personal-key API](../../../../docs/api/personal-keys.md) describes the product flow.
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
