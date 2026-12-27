# Local image file and inventory tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Hosted tool images](../../README.md) › [Local inputs for a hosted image check](../README.md) › Local image file and inventory tests

**Approving a hosted tool image**

Load the local image files → **Test file and inventory checks** → Share the example with Ops tests

Before a hosted tool can be approved, the worker needs trustworthy image files and an
accurate package list. These tests cover file sizes, the scanner address, altered private
settings and mismatched layers. A failure could mean that a damaged file is trusted, or that
the scanner sees a different list from the licence review.

## What it is responsible for

Check file size limits, the scanner address, changes to private settings
and the link between the manifest and the uncompressed layers. Verify
that the inventory sent for vulnerability checks is the one approved
during the licence review.

## Main files

[bundle.test.ts](bundle.test.ts) writes one local bundle per example.
[hosted-licences.test.ts](hosted-licences.test.ts) checks a signed example
against a separate review using the real Cosign and Syft tools.
The [fixture generator](../../licences/test/hosted-licence-fixture.py) also
supplies the Ops test so the job sees the same example.

## How it connects

Developers run these tests when changing the image reader, and the Ops tests reuse the same
signed example to check the whole job against a disposable database.

The file tests use the [operator settings](../src/operator.ts) and
[bundle reader](../src/bundle.ts) directly. The inventory tests combine
the [publisher check](../../verification/README.md) with licence checks
and a controlled vulnerability report. The [Ops tests](../../../../../apps/ops/test/tools/hosted-image-local-tools.test.ts)
check the complete job against a disposable database.

## How to run or test it

Run from the root on Linux. File tests need only temporary storage.
Inventory tests also use Python 3 and the versions of Cosign, Syft
and Grype installed by the test scripts. The database is a test fixture.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/inputs/test
```
