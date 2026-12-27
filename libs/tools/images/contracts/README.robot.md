# Hosted image scan callback

## Signature

Import `Scan` from `@opencrane/tools-images-contracts/scan`. It accepts the
Event Store, silo, server ID, attempt number, image loader, scanner settings
loader, independent checks and an optional cancellation signal, in that order.

`RunImageTool` gives each verifier a way to ask [Ops](../../../../apps/ops/src/dispatcher/images/checks.ts) to run a local tool.
`ImageToolOptions` requires a restricted environment, a timeout in milliseconds
and a byte limit for output. Inventory checks also set the working directory.
The launcher returns standard output and rejects a failed command.

The same module supplies `Inputs` to [Ops](../../../../apps/ops/src/dispatcher/hosted-image-inputs.ts)
and the Catalogue handler. Its three methods are the callbacks above.

The three [independent checks](../../../events/tools/images/src/hosted-image.ts)
supply signature, licence and vulnerability receipts. The worker decides
whether to write a result using those receipts and its own malware verdict.
`ScanResult.status` is `appended` or `unavailable`.

## Private image evidence

`AuthenticatedImageEvidence` identifies the installation, tool, attempt,
platform, manifest digest and malware receipt. Matching fields alone do not
establish origin. The [private image walk](../../../../apps/ops/src/dispatcher/images/image-walk.ts)
records the exact object in its own process only after a clean scan.
The Ops writer checks that identity before consulting any field and before it appends.

## Scanner processes

Use `scannerTimeoutMs` for the one-minute deadline of each Syft, licence
policy and Grype process. The malware client uses the same deadline for each file.
Keep each output within `maximumScannerOutputBytes`
(16 MiB), including the inventory passed to Grype. Both the inventory reader
and the licence receipt use `syftVersion` to identify Syft 1.54.0.

## Image layers

Both vulnerability and malware checks use `databaseLifetimeMs` from
[`settings`](src/settings.ts). Count one day from the database update.
Scanning the same image again does not restart that clock. During admission
and catalogue capture, an earlier receipt expiry still takes precedence.

The publisher verifier recognises the three `LayerFormat` media types.
The malware walk reads only tar and gzip and refuses Zstandard. Both
checks require version 2 of the image manifest. The walk and HTTPS
client each enforce `maximumPartBytes` (20 MiB per extracted file).

## Input checks

Import the validators from `@opencrane/tools-images-contracts/settings`.
The [deployment settings](../../../../apps/ops/README.robot.md#hosted-image-check-jobs)
include the silo, trusted publisher, scanner and local tools. The settings
file must have a positive trust version and `revoked: false`. The manifest
must name 1 to 64 layers. Each layer names a SHA-256 digest, a media type
and a non-negative size. The saved attempt must identify a supported Linux
platform and include a positive attempt number.

## File limits and refusals

The [local reader](../inputs/README.robot.md) and [verifier](../verification/README.robot.md)
use the same limits from `@opencrane/tools-images-contracts/settings`.
The signature can use 64 KiB, each descriptor 1 MiB and each layer 32 MiB.
The local reader counts layer bytes towards the 128 MiB limit. The verifier
includes the manifest and configuration in that total as well.
A signature failure gives `signature_refused`. Content that fails verification
after the signature check gives `image_refused`. A licence policy failure
gives `licence_refused`, even when the vulnerability checker repeats the check.

## Callers

The [handler](../../hosted/registration/src/hosted-image-check.ts) requires
`status` to be `appended` before it can complete a job. The
[worker](../../../../infra/clamav/image-worker.mjs) handles the claim and
the result. Its [declaration](../../../../infra/clamav/image-worker.d.mts)
uses the same function type as the handler.

## Verification

Run the [package checks](README.md#how-to-run-or-test-it) and the
[queue cases](../../../../apps/ops/test/hosted-image-check.test.ts).
