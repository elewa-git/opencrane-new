# Auth

For people, read [README.md](README.md) first.

Auth provides sign-in settings, encrypted session and login-flow cookies, and
step-up freshness checks for the [server](../../../apps/server/README.md). It also signs
and checks short-lived computer and chat-turn passes. It does not grant product
permissions or store membership projections.

The [provider client](../oidc/README.robot.md) owns OpenID Connect requests.
Server uses this package to keep the sign-in details between requests.

## Public contract

Import the [settings](src/config.ts) from `@opencrane/auth/config` and
the [session codec](src/session.ts) from `@opencrane/auth/session`.
The browser sign-in and logout routes use `@opencrane/auth-oidc`
for [provider requests](../oidc/src/oidc-client.ts). Import `LoginRedirect` from
`@opencrane/auth-oidc/types` when storing the pending sign-in.

Import `sessionFor` from `@opencrane/auth/request-session`.
[`sessionFor(request, config, now)`](src/request-session.ts) returns the session
selected by `readSessionCookie`, or `undefined` if no valid session remains.
It uses [every matching cookie](../cookies/README.robot.md) from
`@opencrane/auth-cookies` and the supplied time. A later expired
duplicate cannot hide an earlier valid cookie. The caller still checks the
organisation, membership, permissions and the Origin of any write.

`@opencrane/auth/testing/fixtures` exposes `testAuthConfig` and
`sessionCookie(config, overrides?)`. The cookie builder returns request headers
`{ cookie }`. Defaults are `sub: 'owner'`, `orgId: 'org-acme'`, `roles: []`,
`authTime` in current Unix seconds and `exp: 2000000000`. Named overrides accept
any `SessionData` field. The configured cookie name and session codec are reused.
The [local provider](../../../tests/fixtures/auth/README.md) handles discovery and
sign-in for these tests. The test that starts the provider closes it.
From the repository root, this example demonstrates same-origin return-path handling:

```sh
node --experimental-strip-types --input-type=module -e "import { sanitizeReturnTo } from '@opencrane/auth-oidc/return-to'; console.log(sanitizeReturnTo('https://untrusted.example/'))"
```

It prints `/`. Callers must load validated settings with `loadAuthConfig`, preserve the
flow cookie through callback, and check operation authority. `readSessionCookie`
chooses the last value under the active cookie name that passes decryption, shape
and expiry checks. It returns the session and the exact cookie value together.
Use `hasRecentAuth` for freshness based on the provider's `auth_time`, not login time.
The [provider client](../oidc/README.robot.md) checks the proof key, state and nonce.
`SessionInvalidError`, `SessionExpiredError`, `FlowInvalidError` and `OidcLoginError`
identify rejected data. Configuration errors stop startup; callers sanitise public errors.
Pass the encrypted session’s `idToken` to `buildLogoutUrl` for RP-initiated logout.
The server uses that URL only in a 303 `Location` header after a native form POST;
never return it in JSON or expose it to page JavaScript or logs.
Zitadel ends all accounts in the current browser, not just the hinted account.
Older sessions without a token and provider discovery failures yield `null`.
The server requires the exact Origin and a valid, correctly pinned session before
clearing its cookie. `/auth/me` exposes only public identity fields.

## Storage credentials

Only the [Files client](../../files/storage/src/storage.ts),
[readiness probe](../../../infra/package/object-lease-ready.mjs) and
[pilot backup and restore client](../../../infra/package/pilot-storage.ts)
may import `readStorageLease` from `@opencrane/auth/storage-lease`.
The [dependency rules](../../../.dependency-cruiser.cjs) enforce this even within
Auth and in app tests. Run `nice -n 10 npm run lint:deps` to check the callers.

Each call reads the current JSON file at the supplied path. It requires a non-empty
access key, secret key and session token, and an integer expiry in milliseconds.
The reader rejects expired leases and leases with more than 15 minutes left.
Never log the credentials it returns.

## Configuration and verification

The [configuration source](src/config.ts) owns variable names, required settings and defaults.
Defaults include secure cookies, a 12-hour session, five-minute step-up freshness,
`oc_session` as the session cookie's base name, `oc_auth_flow` for the sign-in flow,
`openid profile email`, and `org_id`/`roles` claims. HTTPS uses `__Host-oc_session`
with `Secure`, `HttpOnly`, `Path=/`, `SameSite=Lax` and no `Domain`. Local HTTP uses
`oc_session_v2`. The same rule applies to a base name set in `OIDC_COOKIE_NAME`.
An HTTPS name that already starts with `__Host-` is used as supplied. With a changed
name, people sign in again and the callback clears the retired cookie at `/`.
Cookies left at other paths under the retired name have no effect.
Zitadel needs its provider-specific claim names and matching scopes.
`OIDC_PROVIDER_LABEL` is an optional public name for Account. The server trims
it and uses “Single sign-on” when it is blank or missing. Use up to 80 characters
from letters, combining marks, numbers, spaces, full stops, ampersands,
apostrophes, parentheses and hyphens. The label has no effect on who can sign in.
Production requires an organisation pin. Keep the cookie key in the secret store;
`OIDC_CLIENT_SECRET_ENV_VAR` names the variable through which a client secret is injected.
`OIDC_EXTRA_IDENTITIES` is a development and test JSON array of `{ "issuer", "subject" }`
objects and defaults to empty. Production startup refuses the variable whenever it is
set, including an empty string or empty array. Production detection ignores case and
surrounding spaces in `NODE_ENV`, as it does for `OIDC_EXPECTED_ORG_ID`.
An entry bypasses only the organisation mismatch: the
token must still be signed by the configured issuer, and both strings must match exactly.
Never put email addresses, usernames or roles in this list. Sign-in uses
`isIdentityAllowed`. Server session routes use `isOrganisationSession`, which also
refuses access when no organisation is configured. The first-owner claim still
requires the installation's own organisation, even in development.
Insecure HTTP and non-secure cookies expose credentials and are only for local tests.

```sh
npm test -- libs/auth
npm run typecheck -w libs/auth/main
```

Tests exercise cookies, expiry, malformed config, PKCE, exact issuer/subject exceptions
and cross-organisation refusal
against a disposable loopback provider. The [dev-stack journey](../../../infra/dev-stack/README.md) also exercises real Zitadel,
including logout, a mismatched organisation pin and a short-lived session.
There is no database state to replay here; rotating the cookie key invalidates old cookies.
Runtime dependencies include jose, Zod and the event-store contract. See the [plan](../../../plan.md) for
identity boundaries and [server](../../../apps/server/README.md) for the logout response contract.

## Computer and turn credentials

Use the [provider choice](../../events/models/providers/src/turn-binding.ts) to keep a
provider ID paired with its saved position on the turn credential.
The Computer image tests import the issuer from `@opencrane/auth/tokens`.
The issuer and verifier import the [workload signature algorithm](../workloads/src/public-keys.ts)
from `@opencrane/auth-workloads/public-keys`.
`tokenIssuer` signs ES256 computer grants (10 minutes) and turn grants (2 minutes).
It exports public `jwks`; `tokenVerifier(jwks, issuer)` applies the same strict
signature, audience and lifetime checks without loading a private key.
`computerCredentials(store, tokens, silo)` issues a turn for a Ready computer and
checks both headers against its event-backed assistant, computer id, generation
and rotated token id. The signed `thread` must match the actual Codex `session-id`;
`conversation`, `requester`, `task` and allowed `model` are also signed. Issuance
requires `threadId`, `task` and the model chosen by the server from its routing
table. Model admission refuses a request whose model differs from the grant.
For a saved personal choice without a company binding, the initial and renewed
passes include `useChatGptPlan: true`. Only the first recorded turn start supplies
this hint. The pass omits `chatGptPlanRef`. The [credential reader](src/credentials.ts) uses the
[posted message](../../events/conversations/turns/src/messages.ts) check for this digest.
Models checks the saved reference
against the message and current connection before sending.
A turn pass accepts up to 20 personal account selections. Use
`maximumPersonalSelections` from `@opencrane/auth/tokens` before signing.
Each entry binds one server and profile to the revision the member selected.

Shared child passes also sign `sharingClass: shared_only` separately from the
restricted execution mode. The issuer validates this optional claim and reads `sessionConfiguration` before signing;
unknown values are refused. Initial and renewed passes use the same issuer.
`libs/models/main/test/shared-child-credentials.test.ts` exercises signing, verification,
model calls and MCP/memory refusal for both passes with real service fixtures.
The models process compares it with the saved computer
start before allowing a call, and refuses shared turns on MCP and memory routes.
An optional active turn token id further narrows `check`; model admission
requires a server-owned first `computer.turn_started` and refuses a
`computer.turn_closed` from any source
and checks live permissions before reserving money. A closed turn cannot reopen.
`check(headers, activeTurnId, deadline)` also accepts an absolute `store.clock.now()`
deadline so its event reads stop retrying with the caller's authority check.
Old readiness events without a generation fail closed until the reconciler observes
and records readiness again. Token values never enter events or projections.

## Computer summary

Import `ComputerControlPhase`, `readComputerControl` and `computerSummary` directly from
`@opencrane/auth/computer-summary`. The phase describes what the Computer stream confirms.
An unverified transition cannot grant control or release an existing pause.

Native descendant start/close records parse but do not enter the authority summary's
turn or thread maps. `computerCredentials.turn` refuses `task: native_descendant`
before issuance. This keeps saved delegation records separate from executable chat turns.

`computerSummary` is the shared `SummaryKind<ComputerSummary>` used by credentials
and server turn commands. The event store keeps up to 64 computers per store
connection. Each use reads new events before copying facts; a dropped summary
rebuilds from the first event. Credentials use the caller's deadline, or `Infinity`
for issuance. They still check every assistant id, computer id, generation and token id.
A suspension, loss or rotated grant saved through another connection affects the
next check. A wrong silo keeps the existing `Computer silo mismatch` error.

The summary stores the newest non-turn lifecycle row, newest claim and newest
claim or resume grant. An open turn keeps its first start, newest start execution
mode and start command keys. Its first close replaces those fields with `hasStart`
and the close's position and status. A later start still sets `hasStart`.
Each thread keeps at most two owners, started turn ids and restricted turn ids.
Two distinct values always answer whether any value differs from the one checked.
Callers copy needed facts in `take`; they never keep the mutable summary itself.

`test/computer-summary.test.ts` checks rebuilding at five cuts, first and newest
facts, compact closed turns, bounded thread sets and checking before changes.
`test/computer-summary-memory.test.ts` checks oversized turn/thread maps and
open start-command keys, including correct old facts after rebuilding.
`test/credentials.test.ts` checks warm reads on 500 earlier turns and suspension
through another store connection. The gateway credentials test in `apps/ops`
also covers races, expiry, resume, loss and generation changes.

The computer kind has a 48 MiB estimated memory budget per store connection.
It counts 256 bytes per turn, 768 per thread and 2,048 per open start-command key.
The extra allowance for open keys covers the first saved start event as well as
its command key. The closed-turn and thread estimates leave room above the
UUID measurements below. Counts are updated as events arrive, so checking the
budget does not scan old turns. A 10,000-turn team assistant with one private
thread per turn uses about 9.8 MiB of this allowance. Four fit together.

Least recently used summaries are dropped whole. A dropped computer rebuilds
from the first event; old closed turns and thread owners cannot be forgotten.
A computer above the entire budget is dropped on its own. Other computers stay
warm. Catch-ups and caller copies can temporarily exceed the retained budget.
More active computers than fit can still cause rebuilds and decision refusals.

Turn data uses the full `computerTurnStartedDataSchema` and
`computerTurnClosedDataSchema` from `@opencrane/events`, including the close status
type. Auth depends on this existing local event package; it adds no third-party
runtime component.

The server and models processes must restart after an event-store restore before
serving requests. Without that restart, the computer summary can skip a suspension
or loss saved at a position reused after the restore, and keep that computer allowed.
The restore drill must check the restarts as well as projection rebuilding.

### Computer summary memory measurement

The synthetic reader in `libs/models/main/test/summary-memory.ts` creates rows on demand
and releases them after use. Ids are 36-character UUIDs. Events include request,
conversation and turn correlation ids. Strings are copied as they would be when
decoding a saved event. Node 22.23.3 runs with `--expose-gc` and a 256 MiB heap cap.
Collected heap before and after releasing the store gives the retained-cache
figure, excluding loaded packages. Heap is sampled every 100 rows and at the end
of the read. The sampled peak covers the build before the final repeat read;
it can miss shorter peaks. `unbounded` disables only the memory budget.

| Shape | Retained cache bytes | Total heap bytes | Sampled peak heap bytes |
| --- | ---: | ---: | ---: |
| One computer, 10,000 closed turns, one thread per turn, unbounded | 9,159,728 | 42,820,736 | 58,870,208 |
| One computer, 10,000 closed turns, five turns per thread, unbounded | 3,510,320 | 37,166,456 | 53,586,240 |
| One computer, 10,000 open private turns, budget enabled | 23,962,760 | 57,500,160 | 67,411,984 |
| Three computers, 10,000 private turns each, budget enabled | 27,479,448 | 61,142,320 | 77,451,912 |
| One oversized computer, 60,000 private turns, budget enabled | 5,272 | 27,412,912 | 107,849,752 |

The first two rows imply about 210 bytes per closed turn and 706 bytes per thread.
String lengths and V8 versions change those costs. The last row keeps no computer
summary: its estimate exceeds 48 MiB, and its next read starts at sequence 1.
The remaining bytes are cache bookkeeping. The sampled peak includes the complete
oversized summary before it is dropped. These measurements cover one kind at a
time, not a live service or simultaneous rebuilds.
The open-turn measurement includes saved first starts and command keys; its
estimated allowance is 30,720,000 bytes, above the 23,962,760 bytes retained.

A repeatable command from the repository root is:

```sh
nice -n 10 npm run measure:summaries:memory -w libs/models/main -- computer 3 10000 1
```

The last argument is turns per thread. Add `unbounded` to compare without the
memory budget. Use `computer 1 60000 1` for the oversized rebuild.
Use `computer-open 1 10000 1` to keep every turn open.

## Sign-in email claims

`completeLogin` copies the signed ID token's string `email` into the encrypted
session, with a maximum of 320 characters. `emailVerified` is true only for the boolean claim `email_verified=true`;
missing, string or false values become false. Both session fields are optional
so older cookies still decode. No request body supplies these claims.
[Provider tests](../oidc/test/oidc-client.test.ts) check them through the loopback provider and a cookie
round trip. The server uses them for fresh bound-invitation acceptance.

Invitation acceptance depends on the
[Zitadel deployment requirements](../../../docs/api/members.md#zitadel-deployment-requirements):
self-registration off in the silo's organisation, no external identity providers
that assert verified emails, only trusted admins setting verified emails, and
`idTokenUserinfoAssertion=true` on the app. Emails are not unique in Zitadel.
The server limits the complete session cookie header to 3,800 bytes and refuses
larger sign-in sessions with a clear error.

`tokenIssuer.memoryContext(payload, expiresAt)` signs ES256 passes for `memory-mcp`.
Expiry is the earlier of the supplied deadline and the operation limit. Remember
allows ten seconds for preparation and five seconds for execution, including final
confirmations. Only the exact operation `remember` with the boolean `preparing: true`
gets the preparation limit. Other Memory operations allow two seconds.
The memory server checks claims and lifetime separately from computer/turn credentials.

## Spending commands

Use `budgetCommandAudience` from [tokens.ts](src/tokens.ts) to sign and
verify a spending change. The wire value remains `budget-admin`. The signed
request identifies the member and the exact command. [Budget](../../../apps/budget/README.md)
still checks administrator access and its writer lease.

## Personal account commands

The `chatgpt-link` audience lasts 30 seconds and binds the silo, member and
digest of the exact command, including the session digest and site origin.
Provider verification and budget configuration use separate audiences.
[Command verification](src/command-capability.ts) checks the signed pass against
the expected audience, silo and request digest. Each caller in Models separately
checks the member and the permissions needed for that operation.

## Signed provider choice

Turn issuance accepts optional `providerId` and `bindingSequence` together.
`computerCredentials.turn` compares them, the model and task with the first saved
start of that turn before signing. A missing or different choice is refused.
`tokenIssuer.turn` validates the pair and signs both claims; it never signs a
provider configuration revision. Legacy turns remain valid without these claims.

`test/provider-turn-validation.test.ts` checks provider-id syntax and length,
fractional binding positions and positions above the safe integer limit at signing.
These tests call the signer directly, so a recorded-turn comparison cannot hide a
missing input check.

## Computer control summary

`ComputerSummary.control` is separate from `lifecycle`, `claim` and `grant`.
`takeover.requested` records requested phase, command id, position, requester,
computer/generation/Pod, lease reference, affected turns and requested time.
`readComputerControl` returns a copy after catching up with saved events. It is
an internal reader; callers must check access before exposing any private fields.
`takeover.pausing` advances a matching request and preserves its requester and
command identity and saves both epochs. `takeover.paused` requires pausing and the
same supervisor epoch. `takeover.failed` requires requested or pausing. Both match
the saved computer, generation, Pod, takeover and turns; mismatches become unverified.
All these phases refuse work.
Replay runs no stop or other outside action.
Generation replacement preserves control until a later checked recovery contract.
Old `takeover.started` and `takeover.ended` shapes become unverified control and
refuse work passes. Neither shape restores work or grants a writer.

`takeover.ended` now accepts a strict input-drain receipt, saved start time, end
time and exact reason. It qualifies only after the matching writer lease or Return.
Only a proved Return may set `canStartNewWork`. `takeover.closure_unknown` keeps the
computer paused without an exact end reason. It keeps the requested end reason so
an identical command can resolve its saved result after a lost reply. Replaying
either record performs no input or tool send. Old end records remain unverified.

## Signed takeover gates

`tokenIssuer.takeoverGate` signs ES256 with `kid: lifecycle`, payload
`typ: takeover-gate`, audience `takeover-gate` and a thirty-second lifetime.
Its input names `silo`, `computer`, `assistant`, `generation`, `podUid`,
`takeoverId` and `affectedTurnIds`. The gateway and decision-service audiences
refuse it. Only trusted server code may call this signer after saving intent;
the bridge connection delivers it before resume. Token values must never enter
logs, errors, events, receipts or API responses. `test/tokens.test.ts` checks
the signature, claims, expiry and audience separation with a real issuer key.

## Saved budget admission refusals

The computer summary retains a chat close's optional `budgetStopId`. The server
uses it to finish recording a refused start after a lost connection, even if the
ceiling has since risen. The field grants no pass and cannot reopen a closed turn.

## Operation-bound egress passes

`tokenIssuer.egress` signs `computer-egress` passes with ES256. The exact destination,
operation id/kind/digest, channel, requester, silo, assistant, computer generation,
conversation, thread, turn and organisation domain-setting position are signed together.
Position zero means no list has been saved.
Expiry is at most 60 seconds and cannot exceed the supplied turn, grant or lease
expiry. Desktop signing requires a lease expiry. `verifyEgressCapability` checks
the requested channel; the shared verifier also enforces the lifetime and audience.
The gateway’s `/egress/capability` route issues these passes after checking the current
computer and turn. CONNECT separately checks access, the domain list and spending.
Desktop admission remains closed until saved lease and control bindings can be checked.

## Scanner service passes

Use `ScannerService` and `ScannerPurpose` from `@opencrane/auth/tokens` for
the [shared scanner contract](../../../docs/specs/phase-5/spec.md#shared-scanner-contract).
`tokenIssuer` copies and checks the optional `scannerIdentity` from trusted
deployment settings. Its silo is 1–200 letters, digits, underscores or hyphens.
Issuance requires an identity. A pass lasts at most 120 seconds.

`scanner` and `verifyScanner` take the same `ScannerRequest` inferred from the
strict runtime schema. Both check the supplied fields again at runtime because
JavaScript clients can omit fields or supply extra claims.
`scanner({ purpose, requestId })` accepts exactly those two fields. Only
`server` can request `upload`. Only `image-worker` can request `image`. The trusted
caller generates a fresh UUID for every scan attempt, including retries. This
library checks UUID syntax; it does not keep a replay store. It reuses the existing
ES256 signer, key file and secret custody. No public minting endpoint is added.
The signed claims are `typ: scanner`, `aud: scanner`, `iss`, `jti`, `iat`, `exp`,
`service`, `silo`, `purpose` and `requestId`. Lifetime is exactly 120 seconds.

`tokenVerifier(jwks, issuer, now, scannerServices)` takes public keys, one trusted
issuer, a clock in seconds and a service-to-silo map, for example
`{ server: 'silo-one', 'image-worker': 'silo-one' }`. Omitted services are denied.
Use one configured verifier per trusted issuer and its keys; request claims must
never choose the issuer, keys or mapping. The verifier copies the mapping.
`verifyScanner(value, { purpose, requestId })` checks the signature, issuer,
exact audience/type, dates, lifetime, allowed service/purpose, mapped silo and
exact pending request. Missing dates, future issue times, expired passes, extra
claims or input fields and lifetimes above 120 seconds refuse. Public-key
replacement rejects old signers.
The general `verify` method refuses scanner passes so it cannot bypass these checks.
Computer and turn passes cannot scan; scanner passes cannot authorise those audiences.

Scanner request refusals return only `Scanner pass refused`, without the token,
claims or underlying error. Passes stay in process memory; callers must never put
them in logs, events, errors or API responses. Signing and checking make no network
request and append no event. No event or public HTTP API field is added; the signed
claim names were checked against the exact `RISKY_FIELD_NAME` expression in the
event security tests and none match it.

`test/scanner-tokens.test.ts` uses real ES256 keys and an injected clock. It checks
both valid identities, independent altered claims, signature and trust failures,
replacement keys, exact requests, forbidden overrides, expiry and fixed errors.
Run it with `nice -n 10 npm test -- libs/auth/main/test/scanner-tokens.test.ts --maxWorkers=2`.

Trusted process wiring, HTTPS wrapper/TLS, loaded-database freshness, consumer
integration and real clean/EICAR qualification are **NOT RUN** and remain later
P5-6a/P5-6b parts. Upload/image admission, Stage B, memory and access checks are
unchanged. This slice alone does not qualify the shared scanner on a fresh install.

## HTTP dependency patches

Fastify is pinned to 5.12.6 (MIT). The shared lockfile also updates fast-uri
to 3.1.9 and 4.2.3 (BSD-3-Clause). Registry metadata and installed licence
files were checked. The [audit notes](../../../docs/process/npm-audit.md#29-october-2026-update)
record the affected paths and the decoder override.

## Saved writer lease

`ComputerSummary.control` accepts a new `takeover.started` shape only after a matching
`takeover.paused` quiet receipt. It retains the writer session, proxy instance and
original deadline through renewal. Return changes the phase to `returning` and keeps
turn admission closed. Historical start and end shapes remain unverified.

## Personal tool handoff cookies

The server reuses exported `createEnvelopeCodec` with a separate purpose for personal
tool consent. Its schema and exact session binding belong to the
[personal OAuth API](../../../docs/api/personal-oauth.md). The envelope format and AES-GCM
checks are unchanged. It contains references and a session digest, never provider tokens.
