# Nightly Memory settings and allowances

## What this is

Check nightly Memory settings, read earlier choices and prepare one allowance for an eligible night.
A member can choose an assistant and a paying group for their collection of
facts. A saved allowance tells them how much could be spent. Actual spending
needs a separate receipt.

## Where it fits

[Server](../../../apps/server/src/memory/README.md) supplies a checked
session when the member changes a setting or opens history. The
[private process](../../../apps/server/src/models-main.ts) asks whether a
saved night still qualifies for an allowance. The caller supplies the
connections and the clock. This package starts no worker, Computer or model.

```mermaid
flowchart LR
  server["apps/server<br/>settings and preparation"] -.-> maintenance["libs/memory/maintenance<br/>nightly choices"]
  maintenance -.-> access["libs/memory/main<br/>scope rights"]
  maintenance -.-> history["libs/memory/history<br/>read position and paging"]
  maintenance -.-> models["libs/models<br/>provider and allowance checks"]
  maintenance -.-> events["libs/event-store<br/>settings and receipts"]
  maintenance -->|reads choices| db["PostgreSQL<br/>Memory read tables"]
```

## What it is responsible for

- Check membership, scope rights and the expected revision before saving settings.
- Check the assistant and payer when a member enables nightly work.
- Return the current choice and a page of earlier outcomes for the same
  requester and scope.
- Verify the selected revisions and the available provider before asking
  for one spending limit.

## Processes it handles

1. **A member updates the assistant.** Check the current choice and
   resolve a repeated request to its saved receipt. Refuse stale changes.
2. **A night is ready for preparation.** Check the saved facts and access
   again. If the allowance was already saved, recover the result from the
   budget event. Leave dispatch disabled.
3. **A member opens history.** Show the saved allowance in cents. Report
   a charge only when the worker has evidence of actual spending.

## How to run or test it

Run from the repository root with the [Server test services](../../../apps/server/README.md#how-to-run-or-test-it).

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-maintenance
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/maintenance
```

Return the receipt for a setting that Server has already authorised and saved.

```ts
import type { StoredEvent } from '@opencrane/event-store/contract';
import { bindingReceipt } from '@opencrane/memory-maintenance/binding';

export function savedChoice(row: StoredEvent)
{
  return bindingReceipt(row);
}
```

## Where to read more

- [Memory](../README.md) shows how permissions and fact changes fit together.
- [Source guide](src/README.md) identifies the settings and preparation handlers.
- [Implementation guide](README.robot.md) describes the time window and recovery.
