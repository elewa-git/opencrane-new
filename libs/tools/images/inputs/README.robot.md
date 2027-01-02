# Scanner file and receipt rules

## Settings

`@opencrane/tools-images-inputs/operator` takes the path supplied by
[Ops](../../../../apps/ops/README.robot.md#hosted-image-check-jobs).
`configuration` checks the silo and hashes the original file bytes.
`scannerReady` requires HTTPS, path `/scan/image-part`, no URL credentials,
query or fragment, and regular files for both the trusted certificate
and the signing key. The worker gets only the scanner settings and silo.

## Image files

`@opencrane/tools-images-inputs/bundle` resolves a directory by silo and
digest. The manifest and configuration are each limited to 1 MiB. Layers
are limited to 32 MiB each and 128 MiB in total. The number of uncompressed
layer digests must agree with the manifest. The [input schemas](../contracts/README.robot.md)
check layer names, sizes and the target platform.

## Receipts

`@opencrane/tools-images-inputs/checks` reads a signature up to 64 KiB.
It calls the [publisher verifier](../verification/README.robot.md), then
the [licence checks](../licences/README.robot.md) and
[vulnerability checks](../vulnerabilities/README.robot.md).
`independentChecks` receives the command from [Ops](../../../../apps/ops/src/dispatcher/images/checks.ts)
as its fourth argument. It gives that command to each verifier separately
from the settings file.

The publisher and licence receipts expire after 120 seconds. Only a
vulnerability receipt matching the tool verdict can be used. The
[worker](../../../../infra/clamav/image-worker.mjs) obtains the malware
verdict separately before recording any result.

## Verification

Use the [queue and real local tool tests](README.md#how-to-run-or-test-it)
to check a failed tool, a changed file and an unavailable verifier.
