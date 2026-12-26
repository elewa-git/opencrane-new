# Publisher verification

## What this is

Check that a trusted publisher signed the image a tool wants to run.
A signature for another repository, image or platform does not qualify.

## Where it fits

The [image input reader](../inputs/src/checks.ts) used by Ops
provides the operator's public key and the local image files. The
[licence checker](../licences/README.md)
checks the signature again on the bytes it inspects. This package asks
[Ops](../../../../apps/ops/src/dispatcher/images/checks.ts) to run [Cosign](src/hosted-cosign.ts)
offline and checks the manifest, settings
and layers against their recorded digests. The reader and verifier apply
the [same file limits](../contracts/README.robot.md#file-limits-and-refusals).

```mermaid
flowchart LR
  ops["Ops"] -->|checks the publisher| verify["Publisher verification"]
  licences["Licence check"] -->|checks its copy of the image| verify
  ops -->|runs offline| cosign["Cosign"]
  verify -->|reads signed files| files["Local image bundle"]
  verify -->|enforces file limits| contract["Scan contract"]
```

## What it is responsible for

Verify the supplied signature and match the requested repository, digest and
[supported platform](../../../events/tools/registration/src/platform.ts).
Check whether the operator still trusts the publisher after reading the files.
The [image worker](../../../../infra/clamav/image-worker.mjs) combines this
result with the licence, vulnerability and malware checks.

## Processes it handles

A failed signature produces a refusal. A missing or changed verifier leaves
the result unavailable. When verification succeeds, the caller receives the
image identity and a summary of the trust settings. Recheck that summary if
the operator might have replaced or revoked a key.

## How to run or test it

Use the public functions for a new check and for checking earlier evidence.

```ts
import { currentHostedVerification, verifyHostedImage } from '@opencrane/tools-images-verification';

const result = await verifyHostedImage(request, trust, read, cosignPath);
if (result.verdict === 'pass')
  currentHostedVerification(result.evidence, request, trust);
```

Run these checks from the repository root on Linux with `strace` installed.

```sh
nice -n 10 npm run typecheck -w libs/tools/images/verification
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/verification/test
```

## Where to read more

See [hosted images](../README.md), the [source](src/README.md),
[tests](test/README.md) and [exact verification rules](README.robot.md).
