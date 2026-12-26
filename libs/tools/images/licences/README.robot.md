# Licence review for a hosted tool image

## Hosted image licence checks

The [input reader](../inputs/src/checks.ts) calls the [licence checker](src/hosted-licences.ts) after publisher verification.
[Ops](../../../../apps/ops/src/dispatcher/images/checks.ts) supplies `options.run` for each check, including
the repeated publisher verification. The checker retains copies of registry bytes, passes those copies through `verifyHostedImage`, and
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

`@opencrane/tools-images-licences` supplies `inspectHostedLicences`.
