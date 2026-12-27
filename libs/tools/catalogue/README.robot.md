# Catalogue and publication

## Direct imports

This directory groups the catalogue packages and holds their shared technical guides.
Import each operation from the package that owns it.

| Import | What the caller does |
| --- | --- |
| `@opencrane/tools-catalogue/registration` | Register a remote service or check the status of a saved registration. |
| `@opencrane/tools-hosted-registration/registration` | Request a hosted installation and check the saved change. |
| `@opencrane/tools-gateway-configuration/prepare` | Prepare gateway settings for a saved publication. |
| `@opencrane/tools-catalogue-memory` | Install the initial Memory tool policy in a silo. |
| `@opencrane/tools-catalogue-explanation/member-availability` | Explain saved tool choices for the checked member inventory. |
| `@opencrane/tools-catalogue/monitor` | Check whether a published catalogue is still current. |

[Hosted instance commands](../instances/main/README.robot.md) own the status,
stop and worker operations for a running tool.

[Integration facts](access/src/facts.ts) and saved tool receipts use the same
[availability fields](../../protocol/tools/register/README.robot.md).
The facts include the publication acknowledgement when checking the review.

## Registration

The [public registry reader](../registry/README.robot.md) checks proposed addresses
before the administrator submits a registration.

[Server](../../../apps/server/src/integrations/routes.ts) checks the administrator
before calling [registerRemote](main/src/registration.ts). `remoteReference` uses the
silo and the HTTPS address checked by Isolation. `registerRemote` reads the
server history and appends `mcp.server_registered` only to an empty stream.
Concurrent requests use the same change reference and separate event ids.
An append conflict returns that reference.

`discoveryStatus` ignores results older than the latest registration.
A saved startup refusal still applies after a later discovery result.
Read the saved declaration with `startupRegistrationSchema` and call
`startupContractRejection` from `@opencrane/tools-credentials-startup/registration`.
Only the [installation worker](../../../apps/agent-gateway/src/discovery/install-worker.ts)
asks [Startup credentials](../credentials/startup/README.robot.md) to save
a refusal against the original event position. The status reader only
explains that decision.

Run `nice -n 10 npx vitest run apps/server/test/tools/catalogue/mcp-discovery.test.ts` and the
[startup checks](../../../apps/server/test/tools/catalogue/installation/startup-mcp.test.ts) with the test services.

## Remote catalogue

Import `remoteRequest` from `@opencrane/tools-discovery/remote` and the
`RemoteNetwork` type from `@opencrane/isolation-network-https/types`.
[remote.ts](../discovery/src/remote.ts) accepts `server/discover` and `tools/list`.
It supplies the protocol version and a new request id. Discovery passes no caller
headers or credentials. Requests have a 1 MiB limit. Replies have a 4 MiB limit.
The reply must decode as UTF-8 and pass the strict JSON checks, including the
request id. The caller receives `resultJson`.

[Isolation](../../isolation/README.robot.md#remote-https-requests) provides
`prepareRemote` and `exchangeRemote`. Tools validates the inventory.
The [monitor](../../../apps/agent-gateway/src/discovery/remote-catalogue-watch.ts) runs on the current budget leader.
Agent Gateway supplies the monitor to the private launcher.
See the [inventory tests](../../../libs/agents/catalogue/test/inventory.test.ts)
and [local discovery tests](../../../infra/dev-stack/stage-b-local.test.ts).

## Personal tool choices

The [route](../../../apps/server/src/integrations/access/tool-permissions.ts) supplies
the signed-in member and the server id. Only this route and the two direct
tests import `@opencrane/tools-catalogue-access/tool-permissions`. Server checks the
body after checking membership, the path and the query. The command uses
the same [Protocol check](../../protocol/tools/personal/README.robot.md)
for direct callers before reading the policy. An invalid sequence leaves the
member’s saved choice unchanged.

[setPersonalToolChoice](access/src/tool-permissions.ts) reads the policy with a
ten-second deadline before starting the shorter access check. Require a
published tool. For Allow, [Models](../mcp/policy/src/mcp.ts) must also
allow this tool under the current admin rule. Refuse any change to that
policy before appending Allow.

Use [choiceSubject](../personal-permissions/src/tool-permissions.ts) for the silo,
member, server and tool. Recheck access at the one conditional append of
`permission.tool_mode_set`. Use the member’s expected sequence and the
deadline from the access check. A saved Allow cannot release a call that
already needs its own approval.

[Approval tests](../../../apps/server/test/tools/approvals/approval-tool-choices.test.ts)
exercise the admin rule and existing approval. The
[execution test](../../../tests/integration/models/personal-mcp/test/personal-tool-execution.test.ts)
checks that a saved Block prevents dispatch and Ask requires approval.

The [Tools command](#personal-tool-choices)
uses `choiceSubject` to address the same stream that `readPersonalToolChoice`
reads for that silo, member, server and tool. Read only the latest event so a
new Block applies even if the projection is behind. Turn offers apply
`effectiveToolMode`. Gateway decisions and the command both use `toolDecision`.
Ask uses the existing exact-action approval flow. Approval cards offer a saved Allow
only when the admin allows the tool and the person's own choice requires Ask.
The personal choice command refuses Allow under admin Ask or Block and checks that
the admin rule did not change before saving. A held call with an approval id still
needs its exact single-use approval after a personal Allow is saved. Later calls
without that id use the current personal choice.

## Gateway preparation

[Gateway configuration](../gateway/configuration/README.md) owns the preparation code.
The [gateway event checks](../../events/tools/gateway/README.robot.md) validate the
complete configuration and the separate acknowledgement for each published tool server.

[prepareGatewayConfigurationHandler](../gateway/configuration/src/gateway-configuration.ts)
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

[Gateway delivery](../gateway/delivery/README.md) owns the renderer.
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

`../gateway/delivery/test/gateway-renderer.test.ts` checks deterministic replay, fixed routes, generated rules,
digest and input refusals, and private-data canaries. Pinned-gateway file loading, zero
dispatch counts for refused names/methods, duplicate-header handling and spoof replacement
are NOT RUN here; they remain PR 2c to keep this change near 600 lines. Runtime rule
enforcement is not established by comparing configuration text. No delivery, reload,
witness, acknowledgement, worker or admission change is included. Fresh-install
qualification is NOT RUN.

## Gateway file delivery

[Gateway delivery](../gateway/delivery/README.md) supplies `gatewayDelivery`.
It is created once with the child captured by `startGateway.onChildSpawn`.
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
`@opencrane/tools-gateway-configuration/worker`, `@opencrane/tools-gateway-delivery`
and `@opencrane/tools-gateway-delivery/renderer` respectively.
The renderer and delivery options are declared in
`@opencrane/tools-gateway-delivery/types`.
The [Tools worker](../gateway/configuration/src/configuration-worker.ts) keeps one delivery object and allows no overlapping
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

The [delivery tests](../../../tests/integration/models/delivery/test/gateway-delivery.test.ts) also check projection-only Ready/Applying/Disabled/Unknown reads,
receipt mismatches, failure deadlines and replay. Generation admission and final-send checks remain row 4. Fresh-install
qualification is NOT RUN. The approval journey prints SKIP until rows 4, 5 and 14.

## Reviewing a catalogue

Import [discoverInventory](../../agents/catalogue/src/discover.ts) from `@opencrane/agents-catalogue/discover`
and [remoteRequest](../discovery/src/remote.ts) from `@opencrane/tools-discovery/remote` for
a remote catalogue. The reader checks at most ten pages. The first request
sets the start for every expiry, capped at five minutes. Repeated cursors,
duplicate accepted names or an oversized inventory fail the request.
[Reply checks](../discovery/src/inventory.validator.ts) use the saved cost and review rules.
[Refusal reasons](../discovery/src/inventory.types.ts) distinguish unusable definitions from
failures of the complete request. The [declaration tests](../../../apps/server/test/tools/catalogue/review/tool-declarations.test.ts)
cover exact zero costs, permission details and omitted fields.
[Hosted capture](../hosted/capture/README.robot.md) uses the supplied trusted transport
and rechecks the exact Pod run and admission before saving a catalogue.
After a lost start reply, check admission again and replay the saved policy
before asking for any tools. Refuse a different writer or a replaced run even
if the original command id still matches.
The [capture tests](../../../apps/server/test/tools/catalogue/review/hosted-capture.test.ts) supply this
transport. Production hosted discovery remains unavailable.

## Saved grants and integration facts

[Model access](../../protocol/models/access/README.robot.md) defines the shared
grant rows and commands. A tool command still names the tool server it affects.

The [access route](../../admin/permissions/src/integrations/access-reads.ts) checks
the current administrator before looking up the registration or grant list.
Only this route imports `@opencrane/tools-catalogue-access/access-reads`.
The [reader](access/src/access-reads.ts) checks the first event for this silo
and server. It reads the member, group and access projection positions.
It checks each grant reference against the saved event before reporting
the separate permission receipt. More than 100 references or a projection
still catching up leaves the list incomplete, with no total.

The [facts route](../../../apps/server/src/integrations/facts.ts) alone imports
`@opencrane/tools-catalogue-access/integration-facts`. It sets a ten-second deadline
and checks current administrator access after loading evidence, including
when a registration is absent. The [reader](access/src/facts.ts) checks the first
registration, policy, saved grants and publication in that order.
It returns grant references without names. The latest publication needs
a matching command, generation, record digest and observation time.
Neither read grants an assistant permission to call the tool.

Run `nice -n 10 npx vitest run apps/server/test/tools/integrations/integration-access-reads.test.ts`
and the [facts tests](../../../apps/server/test/tools/integrations/integration-facts.test.ts)
with the local test services.

## Access explanations

`@opencrane/events-agents/kinds` names a tool server grant for both the
requester and assistant checks. A recorded grant still needs a current
permission check before the server can show private policy details.

Only the [Server route](../../../apps/server/src/integrations/access/explanation-routes.ts)
can import `@opencrane/tools-catalogue-explanation/explanation`. It checks the session,
origin and query first. [Catalogue](explanation/src/tool-explanation.ts) checks
the viewer and requires an active admin to read another member’s permissions.
It uses the [member inventory](../../people/main/README.md) to confirm the
requester and assistant. A member must have a checked grant on the server
before Catalogue loads private rules. A failed check gives no policy details.
[explanationPolicy](explanation/src/access-explanation.ts) reads at most 10,000 events
from the selected server within the supplied deadline.
`checkedToolGrants` checks the requester, the assistant and permission to act
for the assistant. Incomplete information cannot prove a grant is absent.
`extendToolAvailability` returns at most 50 explanations per server and leaves
the total unknown when the catalogue is incomplete or the list overflows.
It uses the [same limit and statuses](../../protocol/people/inventory/src/review-values.ts)
as the validation checks in `@opencrane/protocol-people-inventory`.
The [member inventory tests](../../../apps/server/test/people/inventory/member-inventory.test.ts)
cover removals, missing grants and service failures.

## Keeping the catalogue current

[Server](../../../apps/server/src/models-main.ts) supplies `remoteCatalogueWatch`
with a database connection, event store and leadership check.
The [remote monitor](../../../apps/agent-gateway/src/discovery/remote-catalogue-watch.ts) reads at most 32 catalogue entries
for this silo, sharing a one-second deadline with the leadership check. A failed read
removes all servers from the current list. Only the exact Memory installation
uses local definitions. Other supported installations use remote discovery.
The [watch](main/src/mcp-catalogue-watch.ts) checks each current server.
It compares the [declared revision](../../events/tools/revisions/src/mcp-catalogue.ts) without rounding numbers.
It keeps a new server unavailable until its first successful check.
For the same catalogue, save
[`ToolInspectionOutcome.Unchanged`](../../events/tools/catalogue/src/discovery.ts)
with the digest and expiry. If the check fails, save `ToolInspectionOutcome.Failed`
with the reason `catalogue_watch_unavailable`. Leave network details out of the record.
The worker reports every failed scheduled check as an `Error`. If a dependency
rejects with a different value, the original rejection is available as the cause.
Do not log its contents. Manual checks still reject directly. `GatewayDeliveryMode`
in the [delivery options](../gateway/delivery/src/gateway-delivery.types.ts) distinguishes live
delivery from replay.

The [gateway worker](../gateway/configuration/src/configuration-worker.ts) checks leadership and
the latest saved request before [delivering the file](../gateway/delivery/src/gateway-delivery.ts). See the [catalogue timing rules](#catalogue-watch-and-dispatch-holds-48-pr-3b-first-split).

## Requesting a tool

[Add-on requests](../addons/README.robot.md) check that the selected tool has a
current review before saving the administrator's decision.
The [Memory installer](memory/src/memory-policy.ts) resumes an interrupted setup and
leaves later administrator decisions in place.

## Grant changes

Only the [Admin route](../../admin/permissions/src/integrations/access-changes.ts)
uses `@opencrane/tools-catalogue-access/access-changes`. It checks the administrator
and reads the recorded grants before asking [Access](access/src/access-changes.ts)
to check the server and recipient. Grant and target histories share the original
ten-second deadline. A team needs only its creation event. A grant to a member
or assistant requires an active recipient. Revocation can remove a grant after
the recipient leaves.

Server then starts the short permission check and confirms the saved positions.
Tools appends once at the expected sequence. A conflict reads the first record
after that position. Recheck authority and match the original request before
returning any saved result. A lost reply needs a status check using the same
command reference.

Run the [grant tests](../../../apps/server/test/tools/integrations/integration-access.test.ts)
with the local NATS, PostgreSQL and OpenFGA fixtures. They cover a changed
recipient, loss of admin access, competing changes and a lost reply.

## Hosted image checks

[Ops](../../../apps/ops/src/worker.ts) runs the
[handler](../hosted/registration/src/hosted-image-check.ts) from
`@opencrane/tools-hosted-registration/image-check`. For a human registration or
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
member for [registration](../hosted/registration/src/hosted-registration.ts) and requests for a new check.
Registration receipts, the scan worker, admission replay and hosted capture share the
[installation reader](../../events/tools/registration/README.robot.md#first-installation).
Capture uses the saved admission. It must match the observed image digest and
platform, and still have a valid receipt for every required check.
The scan worker also accepts a separate request for a later attempt.
Each command reads history before asking [Tool review](../review/src/hosted-tool-command.ts)
to check access and conditionally append. Only a rejected or expired check can
start a new attempt for the same image. An exact registration retry must match
the member and the saved payload.

The [image worker](../../../infra/clamav/image-worker.mjs) reads the active
[attempt](../hosted/admission/src/hosted-image-reader.ts) through `@opencrane/tools-hosted-admission/reader`.
Server uses the same reader for status. Only the [retry command](../hosted/admission/src/hosted-request.ts)
asks the policy writer for another check. The reader, retry command and
[scan policy](../hosted/admission/src/image-scan.ts) share the
[history and field checks](../hosted/admission/src/hosted-admission.ts).
Only the private worker, its Ops writer and their tests import
`@opencrane/tools-hosted-admission/scan`. The policy prepares the event with
the expected stream sequence. The Ops writer owns the conditional append. The image reader exposes
only the saved decisions and scan attempts. The
[boundary tests](../hosted/registration/test/hosted-admission-boundary.test.ts) check the application imports.
The [dependency rules](../../../.dependency-cruiser.cjs) restrict the writer,
its implementation and the shared command entry point.

`claimHostedImageScan` records one `mcp.image_scan_claimed` before the image worker
prepares bytes. Its conditional append binds the saved silo, server, image digest,
platform and attempt. A saved claim without a result prevents a second scan, even
through another store wrapper or after restart. A lost claim reply also refuses
another scan. Each caller puts a random claimant id in its event. Only a fresh
append with that caller's saved id permits scanning. A duplicate saved reply
does not. `writeHostedAdmission` records one `mcp.image_checked` per installation attempt.
Its caller supplies one [proof](../hosted/admission/src/hosted-admission.types.ts). The
`scanEvidence` field must be the original object issued after the authenticated
image walk. The writer calls `validateEvidence` to obtain the current clean
verdict and the exact malware receipt being saved. The writer refuses an absent or invented proof,
a different receipt, a non-clean verdict and expired proof. It checks these after
reading history and before its one conditional append. The proof also names the
same silo, server, attempt, image digest and platform. Only the authenticated
image walk adds objects to its private proof set. Its checker cannot add an
object.

The [writer](../../../apps/ops/src/dispatcher/images/image-admission-writer.ts)
checks the original object before reading and immediately before appending with
[the private image walk](../../../apps/ops/src/dispatcher/images/image-walk.ts).
Only the image walk can add objects to its private set.

Append validation refuses any principal other than system/models. The fold keeps
its existing source and principal checks. These are application checks, not separate
NATS credentials; per-process NATS identities remain issue #432.
It binds silo, server, attempt, digest and platform. The event id hashes JSON
[silo, subject, event type, attemptId]. Identical retries recover the original result;
changed retries conflict. Only the models source and system principal count.
`foldHostedAdmission` ignores invalid and later results. Checks last at most 24 hours;
scan databases must also be no older than 24 hours when the result is recorded.
All-pass admission expires at the earliest check expiry or database age limit.

Run the [scan tests](../../../apps/ops/test/tools/hosted-admission.test.ts) and
[proof tests](../../../apps/ops/test/tools/hosted-admission-proof.test.ts) with the local NATS fixture.
The [Ops guide](../../../apps/ops/README.robot.md#hosted-image-check-jobs)
lists the private settings and local checking tools.

[Hosted registration and check commands](#hosted-image-admission-receipts)
use the [conditional writer](../review/README.robot.md#conditional-writes)
that verifies administrator access for tool policy changes.
The image worker and Tools own the claim and result. They keep the original event
identity `system/models`.

## Hosted publisher verification

[Ops](../../../apps/ops/README.robot.md#hosted-image-check-jobs) reads the
operator’s `HOSTED_IMAGE_CUSTODY_FILE` before the checks.
The [local tests](../gateway/delivery/test/README.md) use real binaries with sample inputs.
The [packaged runtime](../../../infra/package/Dockerfile) omits the shared
Python checker and the scanner binaries. It cannot complete these checks alone.

Use [publisher verification](../images/verification/README.robot.md) to check
the image bytes and the operator's current trust settings. The licence checker
uses that evidence before looking inside the image.

The Grype adapter also has a local
subprocess test that exceeds its output limit. It remains unavailable without saving
that output.

[Tools](#hosted-publisher-verification) checks the
publisher, reviewed packages and vulnerability report for the
[Ops worker](../../../apps/ops/src/dispatcher/hosted-image-inputs.ts).
Tools records the image decision and reads the saved result on replay.

## Hosted image licence checks

The [licence checker](../images/licences/README.robot.md) verifies the same
image again before it compares the package inventory and notices.
[Hosted registration](../hosted/registration/README.md) receives its result through
the image worker.

## Hosted image vulnerability checks

The [vulnerability checker](../images/vulnerabilities/README.robot.md) uses the
verified inventory before the licence checker removes the private files.
The [input reader](../images/inputs/README.robot.md) only accepts a receipt
that agrees with the returned verdict.

## Dated MCP catalogue evidence

Tool lists carry check and expiry dates; undated lists cannot authorise calls.
`tool.approval_requested.policySequence` stores the stable `policyRevision`,
not the latest MCP stream position. Unchanged checks keep waiting approvals valid.
Failed checks advance that revision, so a later successful check cannot revive an
unread pending approval. Saved drift stays held through discovery, review and legacy
publication. `test/mcp-dispatch.test.ts` checks zero fixture calls after gateway restart;
this is not a watch-worker restart test. The remaining work is listed in the
[durable hold contract](../../projections/main/README.robot.md#durable-drift-holds-48-pr-3-first-part).
The [projection contract](../../projections/main/README.robot.md#dated-mcp-catalogue-evidence)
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

For local Memory reads, `memoryReadPermission` checks the thread and optional
scope with the same fields as the wire parser. `savedMemoryPolicy` reads the
saved catalogue without sending a request. Discovery selects no facts. A real
tool message keeps its original body digest and the normalised arguments used
to check approval. A local permission does not grant a dispatch permit.

Memory discovery checks recall once and uses the same checked catalogue to decide
whether to list remember. `toolDecision` supplies the existing review, mode and zero-cost
rules for both. The backend repeats its own access check; write confirmations still
read current policy. The slow-read regression keeps the original two-second lifetime.

## Per-tool policy (P3-1)

[Tool review](../review/README.robot.md) checks the installed server
history and confirms administrator access before saving a choice.
Discovery hints suggest choices, never grant access. Modes bind `connectionId`
and `toolRevision`; changed discovery resets to Block. The existing catalogue
projection replays the same fold. Org settings links each register row to its
Tools & access screen, using the authenticated GET/POST
`/api/org/integrations/:serverId/tools` interface with Origin checks on writes.

`startGateway` adds fixed, operator-reviewed `/mcp/:serverId/:connectionId` routes.
The gateway sends installed tool calls to its private listener at `/dispatch/mcp/...`.
[Models](../mcp/sender/src/mcp-dispatch.ts) checks the saved permit and access.
Use [Gateway refusal fields](../../protocol/gateway/README.robot.md) to
distinguish a denied request from an upstream failure.
`toolDispatchServices` gives that listener the silo id, event store and
`admitDispatch` on the current writer. It forwards the same request, access
check and deadline to the same queue. A personal credential limits the queue
wait separately from the time allowed for the request. The writer remains
in the same process and the event store keeps its existing credentials.
The [local sender](../local/README.robot.md) receives the installed
route and the approved request after the final checks. It has no key store.
The [remote tool adapter](../remote/src/exchange.ts)
attaches any released credential and reports the outcome before sending the reply.
Only explicitly credential-free, reviewed tools priced at zero can run. Discovery
and descriptions cannot declare a transport safe. The original JSON bytes stay intact.

Import `mcpDispatchRouteSchema` from [Tools](../dispatch/README.robot.md).
It accepts `serverId`, `connectionId`, `upstream` (host:port),
`generation` and `revisionHeader: 'x-opencrane-mcp-revision'`. Missing generation or
revision contract denies calls. The operator must qualify that backend: it must compare
both `x-opencrane-mcp-revision` (catalogue digest) and `x-opencrane-mcp-generation`
(exact running instance identity) atomically before tool execution. HTTP 409 never retries.
A declaration in an untrusted tool description is not a qualification.

[Protocol](../../protocol/tools/requests/README.robot.md) checks the call and signed
thread before Models reads the policy or decides who may approve it.

[Dispatch observations](../dispatch/README.robot.md#observations) distinguish
a gateway response from the remote adapter’s own evidence.

[Remote tool checks](../remote/README.robot.md) validate revision support and
match the HTTPS response to the original request before returning its bytes.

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
new row is another call's admission. [Authz](../../authz/tools/src/mcp-position.ts)
reads only rows after the checked position. The sender checks access again and
keeps the original deadline. Policy, freshness or hold changes
refuse the pass. Admission advances the write position without changing tool rules,
approval revisions or evidence dates. It therefore does not refuse another caller's
access check. The repeat-until-matching access passes have been removed.
The unchanged authority tests keep their original deadlines and volume limits.
Waiting approvals retain their stable policy revision and can obtain a fresh permit.
The final check reads no complete catalogue or conversation history. Only reviewed transport headers leave this
process; permits and caller credentials do not. A substituted backend or generation fails.
Built-in memory uses the same pass, route binding and conditional admission as other MCPs.
The dispatcher signs `x-memory-context` for that pass and sends it only to the backend.
Server uses the [shared verifier](../../memory/tools/README.robot.md#signed-tool-requests)
to match it to the parsed request. Models keeps the live permission and turn checks.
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
`libs/authz/checks/src/access-changes.logic.ts`, including `agent.output_lost`, so their output rules stay in step.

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
recorded in the [authority-read evidence](../../../docs/process/authority-reads.md).
Each allow/ask/deny appends `decision.recorded` before forwarding; append failure
denies. A decision is admission, not proof of an observed effect.

`seed-model-grants` reacts to `member.joined` and `assistant.created`, appending
one `grant.given` per active model and grantee. Each command does one conditional
append; conflicts fail for ordered retry. Existing grant history, including a
revocation, takes precedence. Duplicate delivery cannot restore revoked access.
OpenFGA only projects these events; rebuild never manufactures grants.

Existing silos must run the [upgrade command](../../../apps/ops/README.robot.md#model-grant-upgrade)
before rebuilding OpenFGA with the updated model and enabling decisions.
The dev-stack startup hook belongs to the separate dev-stack change; no shared
stack files or processes were changed here.

[P3-13 evidence](../../../docs/process/p3-13-budgets-evidence.md) records isolated real-service races, replay and UI checks.

P3-19 binds model reservations to `requestId`. The decision's permit joins gateway
usage and budget settlement without reading log timestamps. Normalised gateway
JSONL contains only UUID correlation and usage or bounded failure codes, including
pre-ext_authz JWT failures without an asserted identity. Ingest is idempotent;
event-store failure preserves safe gateway evidence and denies dispatch. Unmatched
model effects raise one security alert rather than charge an unrelated reservation.
The gateway has no retry policy: a lost upstream reply stays uncertain and does
not cause another upstream attempt. The real gateway → recording upstream audit,
JWT/outage, missing observation and replay cases run in
`PG_TEST_URL=… npx vitest run tests/integration/models/gateway/test/gateway.test.ts`.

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
The shared gateway fixture is exported as `@opencrane/models-runtime-fixture` for API tests.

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
[The HTTP contract and source evidence](../../../docs/process/p3-15-reconcile.md)
cover the screen binding, refusals and remaining live qualification.

## Recorded tool failures and approval actions

The [approval API](../../../docs/api/approvals.md) explains tool failure records and approval actions.

## Exact tool review

`reviewToolPolicy` accepts one exact catalogue and all tool choices. It reads the server
history once before the two-second membership check. It conditionally appends one
`mcp.server_reviewed` event. Saved retries compare the event type, actor and full input.

## Catalogue watch and dispatch holds (#48 PR 3b, first split)

[The Tools catalogue watch](main/src/mcp-catalogue-watch.ts) runs beside the active models dispatcher. Startup holds every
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

[Tools](#gateway-preparation) owns the
[renderer](../gateway/delivery/src/gateway-renderer.ts) and the
[delivery worker](../gateway/configuration/src/configuration-worker.ts).
Tools imports the route builders from `@opencrane/models-gateway-runtime/gateway-config` and checks
the [generation and its members](../gateway/publication/src/gateway-generation.ts) through
`@opencrane/tools-gateway-publication/generation`. The [publication digest](../review/src/publication.ts)
and [tool policy](../review/src/choices.ts) come from `@opencrane/tools-review/publication`
and `@opencrane/tools-review/choices`. [Admission](../gateway/publication/src/gateway-admission.ts) checks
the live acknowledgement and stream position before dispatch.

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
Compare every field of the installed route with the issued permit after a
refresh. Reordering the same fields does not replace an instance. Keep the
existing byte format for the separate digest stored with an approval.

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
The [issuer](../mcp/sender/src/mcp-dispatch.ts) owns the pending permits and signing key.
The [receiver](../mcp/dispatch/src/mcp-dispatch-request.ts) asks it to spend the token
synchronously on a recognised tool path, before reading the body. Two
sockets using the same issuer compete for the same permit. A slow upload
cannot reserve a second attempt.
After reading, require the original digest, current access and unexpired
permit. Use [the exact byte reader](../../models/decision-request/README.robot.md)
to reject an added byte order mark before comparing the digest.
A restart cannot restore a spent or unused permit.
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

## Saved approval dates and cancellation reasons

The [approval API](../../../docs/api/approvals.md) defines the optional UTC fields,
first-use retention and dated permit list. Dates come from approval event envelopes,
not read tables or the read clock. The read fold converts saved offset dates to UTC
before returning them to the browser. `approval.cancelled` has its own strict schema
with an optional `cancelReason`; old events still parse without one. Expiry uses
`approval.expired` and has no cancellation reason. Reads preserve unknown outcomes.

`apps/server/test/tools/approvals/decisions/approvals.test.ts` checks access, restart and audit replay.
The suites in `apps/server/test/tools/approvals/decisions` check retry evidence,
UTC dates and recorded cancellation reasons, including older cancellations.
The reader recognises direct requester/assistant tool-grant revocations only.
Other access refusals do not invent cancellation evidence. A missing turn and
clock-only catalogue expiry still cancel without a reason. UI, native consent,
retry delivery and fresh-install qualification remain outside this change.

## Hosted image check requests

The [private image worker](../../../infra/clamav/image-worker.mjs) uses
`@opencrane/tools-hosted-admission/reader` to load the current attempt.
It sends the signature, licence and vulnerability results to the
[admission writer](../../../apps/ops/src/dispatcher/images/image-admission-writer.ts).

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

## Declared tool evidence for mode changes

[Catalogue modes](../../events/tools/catalogue/src/modes.ts) check the tool name
and selected mode on both administrator and member commands.
`setToolPolicy` requires both explicit zero cost and saved approval details for Allow
and Ask. It cannot fill missing declarations. Exact review uses the same requirement
in `reviewedToolChoices`; the projection checks it again when applying mode events.
History still loads before the two-second authority check. No access streams changed.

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

## Approval reply evidence

The [approval record reader](../approval-record/src/approval-record.ts) checks `approval.decided`
with the [saved decision schema](../../events/tools/approvals/src/approval-decision.ts).
The decision records a member’s choice independently of a later tool reply.

`readApproval` reads the last dispatch for the last consumed permit using the existing
read deadline. `toolReplied` is true only for `adapter_response_received` with the
same approval and request id. It remains false for transport-only, absent or mismatched
evidence. `outcome_unknown` and the existing `canRetry` checks are unchanged.
No extra history read or event write is added.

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
