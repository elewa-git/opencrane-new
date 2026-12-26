# Hosted image scan contract

## What this is

Define how a worker checks the image for a hosted tool. Each request names
a saved attempt so that a retry can replace an earlier request.

## Where it fits

The [Ops dispatcher](../../../../apps/ops/src/worker.ts) gives the
[Catalogue handler](../../catalogue/src/hosted/hosted-image-check.ts) a
function to check an image. That handler and the
[image worker](../../../../infra/clamav/image-worker.d.mts) use the same
[contract](src/scan.types.ts). The worker reads the current attempt from
the event log. The contract also describes the local commands Ops runs for the checks.
It opens no connections.

```mermaid
flowchart LR
  Ops["Ops dispatcher"] -->|supplies the worker| handler["Catalogue handler"]
  handler -->|requests one check| worker["Image worker"]
  handler -.->|expects| contract["Scan contract"]
  worker -.->|implements| contract
  Ops -.->|runs tools within the supplied limits| contract
  reader["Image reader"] -->|bounds the local files| contract
  verifier["Publisher verification"] -->|checks the same limits| contract
```

## What it is responsible for

Describe how a worker requests image bytes, scanner settings and evidence
from the other checks. Validate the [settings and manifest](src/settings.ts)
using the same [platforms](../../../events/tools/registration/src/platform.ts)
as registration. Keep file limits and refusal reasons consistent between
the [local readers](../inputs/README.md) and [signature checks](../verification/README.md).
The worker decides whether the result can be saved.
The handler decides whether the job has finished.

## Processes it handles

The handler checks the saved registration or retry, then passes the silo,
server and attempt identifiers to the worker. The worker asks Ops for the
matching files and settings. Cancellation can interrupt the attempt.

## How to run or test it

Use the public type to check a worker declaration against its caller.

```ts
import type { Scan } from '@opencrane/tools-images-contracts/scan';

type ScanResult = Awaited<ReturnType<Scan>>;
```

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/tools/images/contracts -w libs/tools/catalogue -w apps/ops
nice -n 10 npx vitest run libs/tools/images/contracts/test
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/hosted-image-check.test.ts
```

## Where to read more

See [hosted tool images](../README.md), the [source guide](src/README.md)
the [examples](test/README.md) and the [worker contract](README.robot.md).
