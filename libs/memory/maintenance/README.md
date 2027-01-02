# Nightly Memory settings and allowances

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Memory](../README.md) › Nightly Memory settings and allowances

**Setting up nightly Memory work**

Choose an assistant and payer → **Check the night and allowance** → Request one spending limit

## What this is

Nightly work on saved facts needs an assistant to do it and a group to pay for it. This
package checks a member's choices, then prepares one spending allowance for an eligible
night. Dispatch remains disabled, so preparation starts no assistant work.

## Where it fits

Server uses it to save a member's settings, and a private process uses it to ask whether a
saved night still qualifies for an allowance.

[Server](../../../apps/server/src/memory/README.md) supplies a checked
session when the member changes a setting. [Nightly history](../maintenance-history/README.md)
handles the separate read of earlier choices. The
[private process](../../../apps/server/src/models-main.ts) asks whether a
saved night still qualifies for an allowance. The caller supplies the
connections and the clock. This package starts no worker, Computer or model.

```mermaid
flowchart LR
  server["apps/server<br/>settings and preparation"] -.-> maintenance["libs/memory/maintenance<br/>nightly choices"]
  maintenance -.-> access["libs/memory/main<br/>scope rights"]
  maintenance -.-> history["libs/memory/history<br/>stale writes"]
  maintenance -.-> models["libs/models<br/>provider and allowance checks"]
  maintenance -.-> events["libs/event-store<br/>settings and receipts"]
  maintenance -.-> replies["Protocol<br/>saved receipt values"]
```

### Business logic

- Changing settings requires membership, rights to the collection and the current revision,
  so a stale change is refused.
- Enabling nightly work also requires checks on the chosen assistant and payer.
- Repeating the same change returns its original receipt.
- Facts, access and the provider are checked again before one spending limit is requested,
  and an allowance already saved is recovered from its budget event.
- An allowance shows what could be spent, while actual spending needs a separate receipt.

## What it is responsible for

- Check membership, scope rights and the expected revision before saving settings.
- Check the assistant and payer when a member enables nightly work.
- Verify the selected revisions and the available provider before asking
  for one spending limit.

## Processes it handles

1. **A member updates the assistant.** Check the current choice and
   resolve a repeated request to its saved receipt. Refuse stale changes.
2. **A night is ready for preparation.** Check the saved facts and access
   again. If the allowance was already saved, recover the result from the
   budget event. Leave dispatch disabled.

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
