# Local inputs for a hosted image check

## What this is

Prepare local image files and evidence for the scanner. Ops checks which
attempt is still current. These readers check which files and settings
belong to it.

## Where it fits

[Ops](../../../../apps/ops/src/dispatcher/hosted-image-inputs.ts) supplies a
path to an operator-owned file and the repository in the registration.
It also [starts the tools](../../../../apps/ops/src/dispatcher/images/checks.ts) for these checks.
[Settings](../contracts/src/settings.ts) describe one silo and the local
tools available to check its images. The [image worker](../../../../infra/clamav/image-worker.mjs)
obtains the files through callbacks. Only that worker records a claim and result.

```mermaid
flowchart LR
  ops["Ops"] -->|selects the attempt and starts tools| inputs["Local inputs"]
  inputs -->|checks the signature| publisher["Publisher verification"]
  inputs -->|checks notices and packages| licences["Licence review"]
  inputs -->|checks vulnerabilities| grype["Vulnerability review"]
  inputs -->|opens approved files| storage["Operator directory"]
  worker["Image worker"] -->|requests the image through Ops| ops
```

## What it is responsible for

Check the local scanner address and files before work begins. Bound file sizes
before reading the image. Run [publisher verification](../verification/README.md),
[licence checks](../licences/README.md) and
[vulnerability checks](../vulnerabilities/README.md)
on the same image. Leave malware scanning to the private worker.

## Processes it handles

Ops checks that the settings file has not changed. A failed check produces a
dated receipt and the remaining steps can be skipped. If a checking tool is
unavailable, the caller receives no result. Private file paths stay out of
the job's public error.

## How to run or test it

Pass the operator's path and the silo to the reader before loading an image.

```ts
import { configuration, scannerReady } from '@opencrane/tools-images-inputs/operator';

const settings = await configuration(path, silo);
await scannerReady(settings.parsed);
```

Run the [file and inventory tests](test/README.md) from the root on Linux.
The inventory tests use Cosign and Syft. The Ops checks also require a
disposable database and the scanner tools described in the [Ops guide](../../../../apps/ops/README.robot.md#hosted-image-check-jobs).

```sh
nice -n 10 npm run typecheck -w libs/tools/images/inputs
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/inputs/test
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/hosted-image-check.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/tools/hosted-image-local-tools.test.ts
```

## Where to read more

See [hosted tool images](../README.md), the [source guide](src/README.md)
and the [input limits](README.robot.md).
