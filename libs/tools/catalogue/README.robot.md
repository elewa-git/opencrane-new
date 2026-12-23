# Catalogue and publication

## Remote catalogue

Import `remoteRequest`, `version` and the `RemoteNetwork` type from `@opencrane/tools-catalogue`.
[remote.ts](src/remote.ts) accepts `server/discover` and `tools/list`.
It supplies the protocol version and a new request id. Discovery passes no caller
headers or credentials. Requests have a 1 MiB limit. Replies have a 4 MiB limit.
The reply must decode as UTF-8 and pass the strict JSON checks, including the
request id. The caller receives `resultJson`.

Models provides `prepareRemote` and `exchangeRemote`. Tools validates the inventory.
Server manages catalogue freshness. See the [inventory tests](../../../apps/server/test/inventory.test.ts)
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

Run `nice -n 10 npx vitest run apps/server/test/turn-tool-readers.test.ts`
against the local test services. The [consent tests](../../../apps/server/test/personal-key-consent.test.ts)
also check the effect of a change to the assistant list.

## Gateway preparation

[prepareGatewayConfigurationHandler](src/gateway-configuration.ts)
registers `prepare-gateway-configuration` for the dispatcher. It checks the event
type, publication data, silo, subject and complete saved event. One existing
whole-stream read checks the publication. Preparation shares the
`gateway-configuration:<silo>` database lock with delivery.

The handler uses the job deadline or a 60-second default and observes cancellation.
Acquiring the lock has a one-second limit. A withdrawn publication can make
preparation unavailable. Other failures return a fixed error for retry.
The [gateway tests](../../../apps/ops/test/gateway-configuration.test.ts) need
a disposable NATS server and a PostgreSQL admin URL in `PG_TEST_URL`.

## Reviewing a catalogue

[discoverInventory](src/inventory.ts) checks at most ten pages. The first request
sets the start for every expiry, capped at five minutes. Repeated cursors,
duplicate accepted names or an oversized inventory fail the request.
[Reply checks](src/inventory.validator.ts) use the saved cost and review rules.
[Refusal reasons](src/inventory.types.ts) distinguish unusable definitions from
failures of the complete request. The [declaration tests](../../../apps/server/test/tool-declarations.test.ts)
cover exact zero costs, permission details and omitted fields.
[Hosted capture](src/hosted/hosted-capture.ts) uses the supplied trusted transport
and rechecks the exact Pod run and admission before saving a catalogue.
The [capture tests](../../../apps/server/test/hosted-capture.test.ts) supply this
transport. Production hosted discovery remains unavailable.

## Access explanations

[Server](../../../apps/server/src/integrations/explanation-routes.ts) checks the caller
and supplies the [member inventory](../../people/main/README.md).
[explanationPolicy](src/policy/access-explanation.ts) reads at most 10,000 events
from the selected server within the supplied deadline.
`checkedToolGrants` checks the requester, the assistant and permission to act
for the assistant. Incomplete information cannot prove a grant is absent.
`extendToolAvailability` returns at most 50 explanations per server and leaves
the total unknown when the catalogue is incomplete or the list overflows.
The [member inventory tests](../../../apps/server/test/member-inventory.test.ts)
cover removals, missing grants and service failures.

## Stopping an instance

[stopMcpInstanceHandler](src/instances/mcp-stop.ts) checks that the stored request
matches the event and current run, including its Pod identity. A missing or stale
request performs no work. After Isolation stops the workload the handler checks
again before saving its absence. It rechecks after a conflicting append, up to
three attempts. [The Kubernetes tests](../../../apps/ops/test/mcp-personal-k3d.test.ts)
require a claimed secondary slot and `MCP_PERSONAL_K3D=1` for live workloads.

## Keeping the catalogue current

The [watch](src/mcp-catalogue-watch.ts) runs through [Server](../../../apps/server/src/integrations/remote-catalogue-watch.ts).
It keeps a new server unavailable until its first successful check.
The [gateway worker](src/gateway-configuration-worker.ts) checks leadership and
the latest saved request before asking [Models](../../models/main/src/gateway-delivery.ts)
to deliver it. See the [catalogue timing rules](../../models/main/README.robot.md#catalogue-watch-and-dispatch-holds-48-pr-3b-first-split).

## Requesting a tool

The [Server routes](../../../apps/server/src/integrations/addon-requests.ts)
pass requests and decisions to [Tools](src/addon-requests.ts).
The [Memory installer](src/memory-policy.ts) resumes an interrupted setup and
leaves later administrator decisions in place.

## Instance access

[Members and administrators](src/instances/mcp-instance.ts) can recover an earlier
change by its original reference. A reference to another member's instance
does not grant access. [Worker reports](src/instances/mcp-instance-observation.ts)
must match the saved run and the permission supplied by Server.

## Hosted publisher verification

[Ops](../../../apps/ops/README.robot.md#hosted-image-check-jobs) reads the
operator’s `HOSTED_IMAGE_CUSTODY_FILE` before the checks.
The [local tests](test/README.md) use real binaries with sample inputs.
The [packaged runtime](../../../infra/package/Dockerfile) omits the shared
Python checker and the scanner binaries. It cannot complete these checks alone.

[Ops](../../../apps/ops/src/hosted-image-inputs.ts) calls the
[image verifier](src/hosted/hosted-verification.ts) with the current image.
It has no event writer.
It accepts an operator trust snapshot separately from the image request. Trust names
one exact repository, a positive version, a PEM public key and a revocation flag.
The signature reader supplies a detached Cosign simple-signing payload and signature.
Cosign verifies that payload with the operator key. The verifier checks its exact
subject digest, repository and signature type before reading the manifest.
Only a single OCI manifest for linux/amd64 or linux/arm64 is supported. OCI indexes,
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
