# Memory change receipts

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Memory messages](../README.md) › Memory change receipts

**Changing saved memory**

Send a memory change → **Check the receipt** → Update the panel

## What this is

A connection can drop just after someone saves, corrects or forgets a fact. They then need
to know whether the change happened. A receipt lets the website check the original command
without asking the person to send it again.

## Where it fits

The Web store picks the check for its operation, then compares the receipt with the request.
Nightly maintenance also uses a shared reply value, which confirms that an allowance was
saved without starting any work.

[Nightly maintenance](../../../memory/maintenance/README.md) uses a named
reply value to confirm a saved allowance without starting work.
The [Protocol](../../README.md) validators also run in the browser. The
[Web store](../../../../apps/web/state/memory/README.md) chooses the check
for the operation it requested. [Server](../../../../apps/server/src/memory/README.md)
checks permission and returns the result. The validators run in memory
without making a network request or opening a database.

```mermaid
flowchart LR
  panel["Web<br/>Memory panel"] -.-> store["Web state<br/>save, correct or forget"]
  store -->|sends or checks a command| server["Server<br/>Memory routes"]
  store -.-> receipts["Protocol<br/>change receipts"]
  nightly["Memory<br/>nightly preparation"] -.-> receipts
  receipts -.-> zod["Zod<br/>reply validation"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Has cleanup finished for the accepted removal?"} -->|Yes| yesPath["Receipt can give the forgotten time"]
  decision -->|No| noPath["Keep text hidden, cleanup pending"]
```

- A save is confirmed only when the receipt identifies the collection, fact and revision.
- A correction and a removal remain distinct, even when they share a revision.
- An accepted removal hides the text straight away, although cleanup may still be pending.
- Only a completed removal can give the time the fact was forgotten.
- If the service is busy, its reply can ask the website to retry the save.

## What it is responsible for

- Require the collection, fact and revision before confirming a saved fact.
- Share [named results](src/receipt-values.ts) with the stores that display each change.
- Distinguish a correction from a removal, even for the same revision.
- Require confirmation that a forgotten fact is hidden.
- Recognise when the service asks the website to retry a busy save.

## Processes it handles

The store checks a receipt against the request after validation. If a
removal is accepted, the panel hides the text straight away. The receipt
may still say that cleanup is pending. Only a completed removal can supply
the time the fact was forgotten.

## How to run or test it

Run the [receipt examples](test/memory-changes.test.ts) from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-memory-receipts
nice -n 10 npx vitest run libs/protocol/memory/receipts/test
```

A save reply that only says “saved” cannot identify which fact changed.

```ts
import { memorySaveResultSchema } from '@opencrane/protocol-memory-receipts';

const reply = memorySaveResultSchema.safeParse({ outcome: 'saved' });
```

## Where to read more

- [Reply fields](README.robot.md) lists the expected identifiers and times.
- [Saving](../save/README.md) checks a new fact.
- [Changes](../changes/README.md) describes the other input checks.
- [Memory reads](../reads/README.md) explains which sources can still be shown.
