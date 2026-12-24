# Catalogue and publication

## Public registry search

[Server](../../../apps/server/src/integrations/registry-search.ts) checks the search
and contacts the official registry with a five-second limit. It imports
`pageSize`, `readPage` and `matchingRows` from `@opencrane/tools-catalogue/registry-search`.
The [page reader](src/registry-search.ts) accepts a JSON response of at most
1 MiB and 100 entries. Only active, latest listings with a usable
Streamable HTTP address are shown. The first 20 distinct HTTPS addresses
can be offered for review. Search never contacts those addresses.

Run `nice -n 10 npx vitest run apps/server/test/registry-search.test.ts` with
the test services. The test replaces the registry request with a local reply.

## Registration

[Server](../../../apps/server/src/integrations/routes.ts) checks the administrator
before calling [registerRemote](src/registration.ts). `remoteReference` uses the
silo and the HTTPS address checked by Isolation. `registerRemote` reads the
server history and appends `mcp.server_registered` only to an empty stream.
Concurrent requests use the same change reference and separate event ids.
An append conflict returns that reference.

`discoveryStatus` ignores results older than the latest registration.
A saved startup refusal still applies after a later discovery result.
Only the [installation worker](../../../apps/agent-gateway/src/discovery/install-worker.ts)
imports `@opencrane/tools-catalogue/hosted-registration-review`. It supplies
one saved registration. The [review](src/hosted/hosted-registration-review.ts)
leaves a new installation with no credential contract for the image check.
Otherwise it uses the same [validator](src/startup-credentials.ts) as the status read.
Import this check as `startupContractRejection` from `@opencrane/tools-catalogue/startup-credentials`.
The worker and the status reader use `startupRegistrationSchema` to read the saved
JSON. Keep absence distinct from malformed requirements. The latter still refuse
startup. Both check the [declared requirements](../../events/tools/credentials/README.robot.md#hosted-installation).
It leaves credentials supplied per call to their own checks. For startup it
rejects a lasting secret, an unverified contract or a different image digest.

Only a refusal can append `mcp.server_rejected`. Use the registration sequence
as the expected position. An append conflict leaves the newer record untouched.
An unavailable append fails the review without releasing any credential.

Run `nice -n 10 npx vitest run apps/server/test/mcp-discovery.test.ts` and the
[startup checks](../../../apps/server/test/startup-mcp.test.ts) with the test services.

## Remote catalogue

Import `remoteRequest` from `@opencrane/tools-discovery/remote` and the
`RemoteNetwork` type from `@opencrane/isolation`.
[remote.ts](../discovery/src/remote.ts) accepts `server/discover` and `tools/list`.
It supplies the protocol version and a new request id. Discovery passes no caller
headers or credentials. Requests have a 1 MiB limit. Replies have a 4 MiB limit.
The reply must decode as UTF-8 and pass the strict JSON checks, including the
request id. The caller receives `resultJson`.

[Isolation](../../isolation/main/README.robot.md#remote-https-requests) provides
`prepareRemote` and `exchangeRemote`. Tools validates the inventory.
The [monitor](../../../apps/agent-gateway/src/discovery/remote-catalogue-watch.ts) runs on the current budget leader.
Agent Gateway supplies the monitor to the private launcher.
See the [inventory tests](../../../apps/server/test/inventory.test.ts)
and [local discovery tests](../../../infra/dev-stack/stage-b-local.test.ts).

## Tool offers

Import `buildTurnTools` from `@opencrane/tools-catalogue/turn-tools`.
[Selection](src/turns/turn-tools.ts) checks the saved review and requires the
same definition revision, zero cost and a supported mode. Ask also needs review
details and a caller that can wait for approval. At most 20 servers fit in a
48 KiB list. The complete turn has a 120 KiB limit. Each definition has a
32,768 character limit. Conversations owns the [delivery type](../../conversations/main/src/turns/tool-delivery.ts).

The private builders accept only the fixed Memory definitions. The
[deployment check](src/turns/recall-qualification.ts) is exported as
`@opencrane/tools-catalogue/recall-qualification` for the evidence collector.
It checks all nine results against the source, image and environment. A copied
list cannot reuse an approval. Server still owns the private connection and
[qualification requirements](../../../apps/server/README.robot.md#personal-recall-qualification-p4-15-pr-5a-first-part).

## Personal tool choices

The [route](../../../apps/server/src/integrations/tool-permissions.ts) supplies
the signed-in member and the server id. Only this route and the two direct
tests import `@opencrane/tools-catalogue/tool-permissions`. Server checks the
body after checking membership, the path and the query. The command uses
the same [Protocol check](../../protocol/main/README.robot.md#personal-tool-choices)
for direct callers before reading the policy. An invalid sequence leaves the
member’s saved choice unchanged.

[setPersonalToolChoice](src/policy/tool-permissions.ts) reads the policy with a
ten-second deadline before starting the shorter access check. Require a
published tool. For Allow, [Models](../../models/main/src/mcp.ts) must also
allow this tool under the current admin rule. Refuse any change to that
policy before appending Allow.

Use [choiceSubject](../../models/main/src/tool-permissions.ts) for the silo,
member, server and tool. Recheck access at the one conditional append of
`permission.tool_mode_set`. Use the member’s expected sequence and the
deadline from the access check. A saved Allow cannot release a call that
already needs its own approval.

[Approval tests](../../../apps/server/test/approval-tool-choices.test.ts)
exercise the admin rule and existing approval. The
[execution test](../../models/main/test/personal-tool-execution.test.ts)
checks that a saved Block prevents dispatch and Ask requires approval.

## Turn access

Import `turnToolReaders` from `@opencrane/tools-catalogue/turn-readers`.
The [readers](src/policy/turn-tool-readers.ts) use the supplied store, silo and
access binding. The policy and assistant reads each have a ten-second deadline.
The caller checks the requester and assistant grants separately.

Personal tool preparation and missing-key notices share `turnToolReaders`. Its selection
reader checks `assistantMayUsePersonalKey` before an offer or signed selection. Missing
lists allow only the owner’s personal assistant. Explicit empty lists allow none.
Trusted turn preparation refreshes a selected OAuth account before the selected account
check and assistant creation read run together. Missing-account status reads do not refresh.
They count an otherwise current OAuth account awaiting renewal as connected, so expected
expiry does not show a missing-key notice. Turn offers still require an unexpired token. Assistant consent
uses `readPersonalKeyAssistant`, which retains the first creation and reads only new events.

Run `nice -n 10 npx vitest run apps/server/test/conversations/turns/tools/turn-tool-readers.test.ts`
against the local test services. The [consent tests](../../../apps/server/test/personal-key-consent.test.ts)
also check the effect of a change to the assistant list.

## Gateway preparation

The [gateway event checks](../../events/tools/gateway/README.robot.md) validate the
complete configuration and the separate acknowledgement for each published tool server.

[prepareGatewayConfigurationHandler](src/gateway-configuration.ts)
registers `prepare-gateway-configuration` for the dispatcher. It checks the event
type, publication data, silo, subject and complete saved event. One existing
whole-stream read checks the publication. Preparation shares the
`gateway-configuration:<silo>` database lock with delivery.

The handler uses the job deadline or a 60-second default and observes cancellation.
Acquiring the lock has a one-second limit. A withdrawn publication can make
preparation unavailable. Other failures return a fixed error for retry.
The [gateway tests](../../../apps/ops/test/gateway/gateway-configuration.test.ts) need
a disposable NATS server and a PostgreSQL admin URL in `PG_TEST_URL`.

## Saved gateway configuration renderer

`renderGatewayConfiguration(record, settings)` returns `configBytes` (a UTF-8 Buffer)
and `configDigest` (the SHA-256 of those exact bytes). It checks the saved record with
`gatewayConfigurationSchema`, its record digest and every member's fragment digest.
Settings supply listener ports, a plain HTTP loopback decision URL with an explicit port,
issuer, key file path, optional model upstream and egress URL, and the internal memory route.
The function reads no files, environment, clock or random values. The key stays in its file.

`prepareGatewayRoutes` retains the typed settings alongside those bytes so delivery
can add a loopback check without reading the JSON back. `gatewayPort` accepts integer
ports from 1 to 65535 for the public, readiness and control listeners.

The existing `gatewayConfig` and `mcpRoute` builders keep startup output unchanged.
Each saved member supplies one exact POST route. Its CEL rule permits only one
`tools/call` method header and one non-Block name from that entry. Joined header values
prevent repeated headers from matching. Tool names must match `[a-zA-Z0-9_.-]{1,128}`.
Unknown names and entries with no enabled tools have no allowed rule.
The renderer refuses duplicate server ids, paths, route names and tool names, including
collisions with memory. Allow only entries with no account or a personal account.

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

## Gateway file delivery

`gatewayDelivery` is created once with the child captured by `startGateway.onChildSpawn`.
Its `deliver` operation writes a new 0600 sibling file and renames it over the configuration.
Delivery uses the validated routes directly and serialises the complete file once
after adding the control listener. The renderer's digest excludes a control route containing generation, recordDigest,
configDigest and a random reference for this process. A source-address rule admits only
127.0.0.1. The listener still opens on all interfaces; other source addresses receive 403.
`observe` probes with a one-second deadline and compares the exact response. It checks
that the child is alive, this delivery is still active and saved sources remain current.
Only then does it conditionally append `gateway.configuration_observed`. Both the
process and member receipts require `AppendStatus.Appended` from
`@opencrane/event-store-receipts` for a fresh write. After reading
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

## Per-server gateway receipts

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
replacing the file. Import the worker, delivery and renderer from
`@opencrane/tools-catalogue/gateway/worker`, `@opencrane/tools-catalogue/gateway/delivery`
and `@opencrane/tools-catalogue/gateway/renderer` respectively.
The renderer and delivery options are declared in
`@opencrane/tools-catalogue/gateway/types`.
The [Tools worker](src/gateway/configuration-worker.ts) keeps one delivery object and allows no overlapping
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
[The lock-test receipt](../../../docs/process/ci-flakes-9.md) records the failing-first
check, the negative control and every repeated run under load.
Preparation accepts the attempt's signal and deadline. Cancelled reads stop the preparation
callback before it can append. Append receives those same limits and remains awaited
before releasing the lock. The handler and attempt tests use real PostgreSQL to check
waiting, cancellation, release and pool exhaustion.
Render settings come from the startup gateway options. Memory is optional; when
present its route bytes are unchanged. Replay performs no delivery or observation.

The [delivery tests](../../models/main/test/gateway-delivery.test.ts) also check projection-only Ready/Applying/Disabled/Unknown reads,
receipt mismatches, failure deadlines and replay. Generation admission and final-send checks remain row 4. Fresh-install
qualification is NOT RUN. The approval journey prints SKIP until rows 4, 5 and 14.

## Reviewing a catalogue

Import [discoverInventory](../discovery/src/inventory.ts) from `@opencrane/tools-discovery/inventory`
and [remoteRequest](../discovery/src/remote.ts) from `@opencrane/tools-discovery/remote` for
a remote catalogue. The reader checks at most ten pages. The first request
sets the start for every expiry, capped at five minutes. Repeated cursors,
duplicate accepted names or an oversized inventory fail the request.
[Reply checks](../discovery/src/inventory.validator.ts) use the saved cost and review rules.
[Refusal reasons](../discovery/src/inventory.types.ts) distinguish unusable definitions from
failures of the complete request. The [declaration tests](../../../apps/server/test/tool-declarations.test.ts)
cover exact zero costs, permission details and omitted fields.
[Hosted capture](src/hosted/hosted-capture.ts) uses the supplied trusted transport
and rechecks the exact Pod run and admission before saving a catalogue.
The [capture tests](../../../apps/server/test/hosted-capture.test.ts) supply this
transport. Production hosted discovery remains unavailable.

## Saved grants and integration facts

[Model access](../../protocol/models/access/README.robot.md) defines the shared
grant rows and commands. A tool command still names the tool server it affects.

The [access route](../../admin/permissions/src/integrations/access-reads.ts) checks
the current administrator before looking up the registration or grant list.
Only this route imports `@opencrane/tools-catalogue/access-reads`.
The [reader](src/policy/access-reads.ts) checks the first event for this silo
and server. It reads the member, group and access projection positions.
It checks each grant reference against the saved event before reporting
the separate permission receipt. More than 100 references or a projection
still catching up leaves the list incomplete, with no total.

The [facts route](../../../apps/server/src/integrations/facts.ts) alone imports
`@opencrane/tools-catalogue/integration-facts`. It sets a ten-second deadline
and checks current administrator access after loading evidence, including
when a registration is absent. The [reader](src/facts.ts) checks the first
registration, policy, saved grants and publication in that order.
It returns grant references without names. The latest publication needs
a matching command, generation, record digest and observation time.
Neither read grants an assistant permission to call the tool.

Run `nice -n 10 npx vitest run apps/server/test/integration-access-reads.test.ts`
and the [facts tests](../../../apps/server/test/integration-facts.test.ts)
with the local test services.

## Access explanations

Only the [Server route](../../../apps/server/src/integrations/explanation-routes.ts)
can import `@opencrane/tools-catalogue/explanation`. It checks the session,
origin and query first. [Catalogue](src/policy/tool-explanation.ts) checks
the viewer and requires an active admin to read another member’s permissions.
It uses the [member inventory](../../people/main/README.md) to confirm the
requester and assistant. A member must have a checked grant on the server
before Catalogue loads private rules. A failed check gives no policy details.
[explanationPolicy](src/policy/access-explanation.ts) reads at most 10,000 events
from the selected server within the supplied deadline.
`checkedToolGrants` checks the requester, the assistant and permission to act
for the assistant. Incomplete information cannot prove a grant is absent.
`extendToolAvailability` returns at most 50 explanations per server and leaves
the total unknown when the catalogue is incomplete or the list overflows.
It uses the [same limit and statuses](../../protocol/people/inventory/src/review-values.ts)
as the validation checks in `@opencrane/protocol-people-inventory`.
The [member inventory tests](../../../apps/server/test/people/inventory/member-inventory.test.ts)
cover removals, missing grants and service failures.

## Stopping an instance

[stopMcpInstanceHandler](src/instances/mcp-stop.ts) checks that the stored request
matches the event and current run, including its Pod identity. A missing or stale
request performs no work. After Isolation stops the workload the handler checks
again before saving its absence. It rechecks after a conflicting append, up to
three attempts. [The Kubernetes tests](../../../apps/ops/test/mcp-personal-k3d.test.ts)
require a claimed secondary slot and `MCP_PERSONAL_K3D=1` for live workloads.

## Keeping the catalogue current

[Server](../../../apps/server/src/models-main.ts) supplies `remoteCatalogueWatch`
with a database connection, event store and leadership check.
The [remote monitor](../../../apps/agent-gateway/src/discovery/remote-catalogue-watch.ts) reads at most 32 catalogue entries
for this silo, sharing a one-second deadline with the leadership check. A failed read
removes all servers from the current list. Only the exact Memory installation
uses local definitions. Other supported installations use remote discovery.
The [watch](src/mcp-catalogue-watch.ts) checks each current server.
It compares the [declared revision](../../events/main/src/mcp-catalogue.ts) without rounding numbers.
It keeps a new server unavailable until its first successful check.
The worker reports every failed scheduled check as an `Error`. If a dependency
rejects with a different value, the original rejection is available as the cause.
Do not log its contents. Manual checks still reject directly. `GatewayDeliveryMode`
in the [delivery options](src/gateway/gateway-delivery.types.ts) distinguishes live
delivery from replay.

The [gateway worker](src/gateway/configuration-worker.ts) checks leadership and
the latest saved request before [delivering the file](src/gateway/gateway-delivery.ts). See the [catalogue timing rules](../../models/main/README.robot.md#catalogue-watch-and-dispatch-holds-48-pr-3b-first-split).

## Requesting a tool

The [Server routes](../../../apps/server/src/integrations/addon-requests.ts)
pass checked requests and decisions to [Tools](src/addon-requests.ts).
The [command types](../../protocol/main/src/addon-requests.types.ts) describe
the result of checking the submitted text. Direct calls run the same check.
A request records the signed-in member. Adding a tool requires a current
review, checked again before saving the decision. A change to that review
leaves the [request open](../../../apps/server/test/addon-requests.test.ts).
The [Memory installer](src/memory-policy.ts) resumes an interrupted setup and
leaves later administrator decisions in place.

## Instance access

[Members and administrators](src/instances/mcp-instance.ts) can recover an earlier
change by its original reference. A reference to another member's instance
does not grant access. [Worker reports](src/instances/mcp-instance-observation.ts)
must match the saved run and the permission supplied by Server.

## Grant changes

Only the [Admin route](../../admin/permissions/src/integrations/access-changes.ts)
uses `@opencrane/tools-catalogue/access-changes`. It checks the administrator
and reads the recorded grants before asking [Tools](src/policy/access-changes.ts)
to check the server and recipient. Grant and target histories share the original
ten-second deadline. A team needs only its creation event. A grant to a member
or assistant requires an active recipient. Revocation can remove a grant after
the recipient leaves.

Server then starts the short permission check and confirms the saved positions.
Tools appends once at the expected sequence. A conflict reads the first record
after that position. Recheck authority and match the original request before
returning any saved result. A lost reply needs a status check using the same
command reference.

Run the [grant tests](../../../apps/server/test/integration-access.test.ts)
with the local NATS, PostgreSQL and OpenFGA fixtures. They cover a changed
recipient, loss of admin access, competing changes and a lost reply.

## Hosted image checks

[Ops](../../../apps/ops/src/worker.ts) runs the
[handler](src/hosted/hosted-image-check.ts) from
`@opencrane/tools-catalogue/hosted-image-check`. For a human registration or
new attempt it checks the exact saved event, with a ten-second limit on that
read. It checks the current attempt before asking Ops for trusted inputs.
The [scanner](../../../infra/clamav/image-worker.mjs) still owns the claim
and the checked result. The worker and handler share the
[scan contract](../images/contracts/README.md).

On restart, `recoverHostedImageChecks` reads the log in batches of 256.
Only the latest matching attempt per server can need a new job. A queue entry
with different data stops recovery. A matching entry or a handler receipt
prevents another enqueue. Failed image jobs are retried separately.
Recovery itself never runs the scanner.

Run the [queue tests](../../../apps/ops/test/hosted-image-check.test.ts)
and [scanner tests](../../../scripts/clamav-image-client.test.mjs).
See the [private settings](../../../apps/ops/README.robot.md#hosted-image-check-jobs)
for the local tools and fixture.

## Hosted image admission receipts

The [Server routes](../../../apps/server/src/integrations/routes.ts) supply the authenticated
member for [registration](src/hosted/hosted-registration.ts) and requests for a new check.
Registration receipts, the scan worker and admission replay share the
[installation reader](../../events/tools/registration/README.robot.md#first-installation).
The scan worker also accepts a separate request for a later attempt.
Each command reads history before asking [Models](../../models/main/src/hosted-tool-command.ts)
to check access and conditionally append. Only a rejected or expired check can
start a new attempt for the same image. An exact registration retry must match
the member and the saved payload.

The [image worker](../../../infra/clamav/image-worker.mjs) reads the active
[attempt](src/hosted/hosted-image-reader.ts) through `@opencrane/tools-catalogue/hosted-image-reader`.
Server uses the same reader for status. Only the [retry command](src/hosted/hosted-request.ts)
asks the policy writer for another check. The reader, retry command and
[private worker](src/hosted/image-admission-writer.ts) share the
[history and field checks](src/hosted/hosted-admission.ts).
Only the scanner worker and its tests import
`@opencrane/tools-catalogue/image-admission-writer`. Neither `@opencrane/tools`
nor the catalogue’s main entry point exports the two writes. The
[boundary tests](test/hosted-admission-boundary.test.ts) check the application imports.
The [dependency rules](../../../.dependency-cruiser.cjs) restrict the writer,
its implementation and the shared command entry point.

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
object.

[Image scan evidence](src/hosted/image-scan-evidence.ts) checks membership
of the private set held by [the image walk](../../../infra/clamav/image-walk.mjs).
The checker cannot add objects to that set.

Append validation refuses any principal other than system/models. The fold keeps
its existing source and principal checks. These are application checks, not separate
NATS credentials; per-process NATS identities remain issue #432.
It binds silo, server, attempt, digest and platform. The event id hashes JSON
[silo, subject, event type, attemptId]. Identical retries recover the original result;
changed retries conflict. Only the models source and system principal count.
`foldHostedAdmission` ignores invalid and later results. Checks last at most 24 hours;
scan databases must also be no older than 24 hours when the result is recorded.
All-pass admission expires at the earliest check expiry or database age limit.

Run the [scan tests](test/hosted-admission.test.ts) and
[proof tests](test/hosted-admission-proof.test.ts) with the local NATS fixture.
The [Ops guide](../../../apps/ops/README.robot.md#hosted-image-check-jobs)
lists the private settings and local checking tools.

## Hosted publisher verification

[Ops](../../../apps/ops/README.robot.md#hosted-image-check-jobs) reads the
operator’s `HOSTED_IMAGE_CUSTODY_FILE` before the checks.
The [local tests](test/README.md) use real binaries with sample inputs.
The [packaged runtime](../../../infra/package/Dockerfile) omits the shared
Python checker and the scanner binaries. It cannot complete these checks alone.

[Ops](../../../apps/ops/src/dispatcher/hosted-image-inputs.ts) calls the
[image verifier](src/hosted/hosted-verification.ts) with the current image.
It has no event writer.
It accepts an operator trust snapshot separately from the image request. Trust names
one exact repository, a positive version, a PEM public key and a revocation flag.
The signature reader supplies a detached Cosign simple-signing payload and signature.
Cosign verifies that payload with the operator key. The verifier checks its exact
subject digest, repository and signature type before reading the manifest.
Only a single OCI manifest for a [supported platform](../../events/tools/registration/src/platform.ts)
is accepted. OCI indexes,
foreign layers and other formats fail. Configuration and every layer must match their
size and SHA-256 digest. Candidate bytes are never executed or extracted.

The reader receives repository, resource and AbortSignal. It must limit bytes while
receiving them. This module also checks returned sizes, copies bytes and imposes a
one-second read deadline even if cancellation is ignored. The Ops worker reads
an operator-owned local bundle. It does not fetch candidate bytes from a registry.
Reviewed HTTPS destinations, address pinning, credentials and bounded streaming
remain prerequisites for connecting a real registry.
The signature can use up to 64 KiB. The manifest and configuration can each use 1 MiB.
The limit is 32 MiB per layer, 64 layers and 128 MiB total.
The subprocess has a ten-second deadline and 64 KiB output limit. Its temporary files
are private, its environment excludes inherited credentials, and its output is discarded.
The verifier copies the configured Cosign binary into that private directory, checks
its pinned SHA-256 and runs only the checked copy. A success string from a replacement
program is unavailable, even if that program exits successfully.
`SIGSTORE_REKOR_PUBLIC_KEY` names the local operator key file. In Cosign 2.6.1 this
prevents the automatic TUF metadata download, including with an empty HOME.
`--offline` and `--insecure-ignore-tlog` disable transparency-log lookups. `--key`
still verifies the signature. No public trust service is needed.
Only complete, recognised signature rejection messages from an exit-1 process return
`signature_refused`. File errors and unknown errors return `verifier_unavailable`.
Subprocess output is inspected for that distinction but never returned or logged.

Evidence contains only image/platform, trust version, public-key fingerprint and trust
hash. `currentHostedVerification` must receive current operator trust before evidence
is used. Replacement, revocation, changed scope or a changed image invalidates it.
The verifier also repeats that check after reading bytes. Neither result is admission.
Signature and licence checks alone cannot admit an image. The saved result
also needs completed vulnerability and malware checks.

Tests fetch checksum-pinned Cosign 2.6.1 into `.tools` using `scripts/fetch-cosign.sh`.
[Cosign's licence](https://github.com/sigstore/cosign/blob/v2.6.1/LICENSE) is Apache-2.0.
The tests install no binary, dependency or bundled component in the runtime image.
Review the runtime binary and bundled notices before deployment.
Fixtures sign in memory with temporary keys. They save no private key.
The fake registry tests real Cosign verification, both architectures, refusals, byte
limits, outages, trust replacement and pending admission. They make no model calls.
The offline regression uses `strace` to block socket creation and record network calls
across every Cosign thread. It requires a valid signature to pass without any IPv4 or
IPv6 socket attempts. Install `strace` before running this test. CI installs it too.
It is test tooling only, licensed under LGPL-2.1-or-later, with no runtime image change.
The forged-success regression uses an executable that prints a success string. The
pin check refuses it before execution. A missing binary is unavailable, while a
wrong signing key is a real signature failure. The Grype adapter also has a local
subprocess test that exceeds its output limit. It remains unavailable without saving
that output.

## Hosted image licence checks

Ops calls the [licence checker](src/hosted/hosted-licences.ts) after publisher verification.
It retains copies of registry bytes, passes those copies through `verifyHostedImage`, and
stages them as an OCI directory only after verification passes. It never fetches them again.
Syft 1.54.0 scans that local directory with `all-layers`. No candidate process runs.
The checker reads Syft into a private directory, checks that copy's SHA-256 digest and
runs the copy. Changing the configured path after the read cannot change what runs.
The scanner binary and SPDX 3.28 data use the existing computer build's checksum pins.
The test downloader adds neither to a runtime image.
Syft's [Apache-2.0 licence](https://github.com/anchore/syft/blob/v1.54.0/LICENSE)
allows this tooling use. Runtime packaging and bundled dependencies still need review.

The operator supplies a separate JSON review file, never an installer or image declaration.
Its `imageDigest` binds the exact manifest. `inventory` maps each compressed layer digest to
all regular file paths and hashes, including files later deleted. `packages` names every
expected `type:name@version`. Missing or extra packages fail. Reviewers must include
unrecognised binaries in `evidence.artifacts`. `noticeHashes` pins all collected metadata and
notice files. `applications`, `texts`, `aliases`, `debianLabels` and `evidence.apt` use the
existing computer licence policy's formats, with no computer review entries imported.
The operator must verify apt evidence against signed Debian archive indexes. Image-supplied
apt claims do not establish trust. `osLayers` explicitly lists the reviewed OS layer digests.
Every Debian package location must belong to those layers, with exact archive identity and
main-component evidence. Application packages still require OSI licences in those layers.
Bundled free notices require their own component, source, licence and reason.

The Python checker imports `apps/computer/check-licences.py` for the shared policy and reads
archive members without extracting them. It checks expanded layer hashes before scanning.
The limits are 128 MiB fetched bytes, 512 MiB expanded bytes across all layers,
50,000 entries and 16 MiB per regular file. Links, special files, zstd layers, duplicate paths
within a layer and differing notices at the same path across layers fail the check.
Each subprocess has a 60-second
deadline and 16 MiB output limit. Temporary data is private and removed after the attempt.
No inherited credentials enter the scanner environment. Results contain only fixed codes,
image/trust evidence, SBOM and review digests. Trust is checked again after scanning.
The checker removes the raw software bill of materials (SBOM) after the scan.

Tests use generated signed OCI bytes, a fake registry, real Cosign and real pinned Syft.
They cover complete application/OS reviews, missing or changed notices, unknown and forbidden
licences, incomplete inventories, OS misclassification, scanner/registry outages and
replacement of the configured Syft path after its bytes are read.
The verifier tests cover both architectures, incorrect signers, substitution and hash checks.
These tests do not qualify scanning or startup on a fresh installation.

## Hosted image vulnerability checks

[inspectHostedVulnerabilities](src/hosted/hosted-vulnerabilities.ts) reuses the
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
The exact SBOM is at most 16 MiB. The database archive is at most 512 MiB. Each
subprocess has a 60-second limit and 16 MiB output cap. The full attempt allows
three minutes. Grype 0.121.0
[keeps the Syft image source](https://github.com/anchore/grype/blob/v0.121.0/grype/pkg/syft_sbom_provider.go)
and [reports an image object as its target](https://github.com/anchore/grype/blob/v0.121.0/grype/presenter/models/source.go).
The report must name the checked image manifest, platform, layer digests, binary version
and database build. The adapter copies input and settings before scanning and refuses
changes to the caller's values before returning. Missing, duplicated or malformed
output, ignored findings, package alerts, unknown severity and High or Critical
findings all fail the check. The result carries
only digests, counts, dates and a receipt matching the existing vulnerability check
shape. Raw SBOM and report bytes stay in private scratch and are removed.

The tests use a controlled clock, a pinned real Grype binary and local database and
process fixtures. They do not scan against a real database or qualify a deployed
scanner. The Ops worker uses the results for the current attempt.
Replay reads saved metadata without invoking Grype.
