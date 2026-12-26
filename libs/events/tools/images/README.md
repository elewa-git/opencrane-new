# Hosted image records

## What this is

Check claims, retries and the four receipts for a hosted tool image.
An image packages the software a tool server runs. A reader needs to know
which version was checked and whether every required check passed.

## Where it fits

These [Tool events](../README.md) run in memory. The
[image worker](../../../../infra/clamav/image-worker.mjs) checks the evidence it produces.
The [catalogue](../../main/src/mcp-events.ts) uses the same checks to register saved
records. The [projection](../../../projections/main/src/mcp-catalogue.ts) reads them back.

```mermaid
flowchart LR
  worker["Image worker"] -.-> records["Hosted image records"]
  registry["Event registry"] -.-> records
  view["Catalogue projection"] -.-> records
  records -.-> fields["Server identifiers"]
  records -.-> registration["Registered platform"]
```

## What it is responsible for

- Check the server, digest, platform and attempt number on a retry or claim.
- Distinguish a refusal from a check that could not finish.
- Require signature, licence, vulnerability and malware results for the same image.

## Processes it handles

The worker claims a scan before opening image files. When a check fails, the
worker may skip later checks and record that it did so. A retry identifies
the earlier registration and the last sequence the requester saw.

The checks interpret stored evidence. They grant no permission to run a tool
and call no registry or scanner.

## How to run or test it

Run the checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-tools-images
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/contracts/test/receipts.test.ts
nice -n 10 npm run lint:event-writers
```

Read the saved claim for a first attempt.

```ts
import { hostedImageScanClaimedSchema } from '@opencrane/events-tools-images';

const saved = {
  serverId: 'calendar', attemptId: 1, imageDigest: 'a'.repeat(64), platform: 'linux/amd64',
  claimantId: '00000000-0000-4000-8000-000000000001',
};
const claim = hostedImageScanClaimedSchema.parse(saved);
```

## Where to read more

- [Record checks](README.robot.md) lists the receipt and retry requirements.
- [Source guide](src/README.md) shows where the checks live.
- [Image workers](../../../tools/images/README.md) explains how the evidence is collected.
