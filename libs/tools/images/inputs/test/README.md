# Local image file and inventory tests

Check which files the worker can trust and which packages the scanners see.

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
