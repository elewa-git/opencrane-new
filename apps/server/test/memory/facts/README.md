# Reading and correcting facts

Check what members can see and change through the Memory HTTP routes.

## What it is responsible for

Keep private facts out of other members’ searches, previews and correction receipts.
Distinguish a temporary failure to fetch a source from a refusal to show it.

## Main files

- [Visibility](visibility.test.ts) covers scope selection, search order and changes to access.
- [Details](detail.test.ts) checks sources, missing keys and the size of a reply.
- [Turn previews](turn-preview.test.ts) check what a later assistant turn may use.
- [Corrections](correction.test.ts) cover competing revisions, interrupted writes and retries.

## How it connects

The [HTTP fixture](../../support/memory/http/README.md) creates members, assistants and facts.
Server checks membership and grants against real events before returning any saved text.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/facts
```
