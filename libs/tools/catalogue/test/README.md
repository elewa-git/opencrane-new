# Tool catalogue checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool catalogue](../README.md) › Tool catalogue checks

**Testing the tool catalogue**

Prepare sample images and settings → **Test each catalogue check** → Run the live delivery tests

Mistakes in the catalogue could offer an unsafe tool or send the wrong settings to the
gateway. These tests try bad signatures, invented evidence and incorrect routes to confirm
that each is caught. A failure could mean that a rejected image looks acceptable, or that
private worker operations are exposed through Server.

## What it is responsible for

Distinguish a rejected image from an unavailable checking tool.
Keep reports and untrusted files out of the results returned to Ops.

## Main files

- [Admission](../../../../apps/ops/test/tools/hosted-admission.test.ts) checks who can claim a scan and record the result.
- [Private proof](../../../../apps/ops/test/tools/hosted-admission-proof.test.ts) checks that invented evidence is refused.
- [Entry points](hosted-admission-boundary.test.ts) keep private worker operations out of Server.
- [gateway-renderer.test.ts](gateway-renderer.test.ts) checks routes, headers and usage reporting.
- [Publisher tests](../../images/verification/test/README.md) check signatures and image bytes.
- [The licence policy test](../../images/licences/test/README.md) runs the checker in a temporary directory.
- [The inventory tests](../../images/inputs/test/hosted-licences.test.ts) checks packages and notices against the review.
- [The vulnerability suite](../../images/vulnerabilities/test/README.md) tests scanner reports.

## How it connects

Maintainers check routes offline and images with scanning tools and a sample vulnerability
database. The live delivery tests need a private setup with a running gateway, event log and
database.

The renderer builds routes offline. The [live delivery tests](../../../models/main/test/gateway-delivery.test.ts)
need the private Models fixture that owns the child process, NATS JetStream and PostgreSQL.

The [image checks](../src/hosted/README.md) use Cosign, Syft and Grype.
The tests share an [image fixture](../../images/licences/test/hosted-licence-fixture.py)
with the [Ops worker tests](../../../../apps/ops/test/tools/hosted-image-local-tools.test.ts).
A local database fixture stands in for a deployed vulnerability database.

## How to run or test it

Run `nice -n 10 npx vitest run libs/tools/catalogue/test` from the repository root.
The signature tests need `strace`. The test scripts download the expected tools
into `.tools` and check their digests. The Python policy test alone needs no download.
