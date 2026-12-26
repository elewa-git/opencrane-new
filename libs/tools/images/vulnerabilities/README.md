# Vulnerabilities in a hosted tool image

## What this is

Check the verified inventory against a local vulnerability database.
A missing or stale report cannot qualify a tool for use.

## Where it fits

The [image reader](../inputs/README.md) asks for this check while preparing
the worker's receipts. The [licence checker](../licences/README.md)
supplies the package inventory it produced from the same signed image.
[Ops](../../../../apps/ops/src/dispatcher/images/checks.ts) starts the checked copy of Grype.
The [private worker](../../../../infra/clamav/image-worker.mjs) receives
a result for one saved attempt.

```mermaid
flowchart LR
  reader["Image reader"] -->|requests one check| checks["Vulnerability check"]
  checks -->|requires verified inventory| licences["Licence check"]
  checks -->|requests a local scan| ops["Ops"]
  ops -->|starts| grype["Pinned Grype binary"]
  grype -->|uses the reviewed archive| database["Private vulnerability database"]
```

## What it is responsible for

Check which packages Grype scanned and which database it used. Inspect
the report for serious vulnerabilities. Keep raw package and scanner
reports private. Pass only the evidence the worker needs to record a result.

## Processes it handles

A complete report identifies the signed image, the package list and a recent
database. A high or critical finding fails the check. An unreadable database
or unavailable scanner cannot produce a passing receipt.

## How to run or test it

Use the same approved reader and operator settings as the licence check.

```ts
import { inspectHostedVulnerabilities } from '@opencrane/tools-images-vulnerabilities';

const result = await inspectHostedVulnerabilities(request, trust, read, tools);
```

Run from the repository root on Linux. The tests use a local copy of Grype,
a controlled clock and test data for the database and scanner results.

```sh
nice -n 10 npm run typecheck -w libs/tools/images/vulnerabilities
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/vulnerabilities/test
```

## Where to read more

See [hosted images](../README.md), the [source guide](src/README.md),
[report examples](test/README.md) and [exact database checks](README.robot.md).
