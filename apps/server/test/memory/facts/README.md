# Reading and correcting facts

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Memory request fixtures](../README.md) › Reading and correcting facts

**Reviewing saved facts**

Search for a fact → **Read it and check its source** → Correct it if needed

Members need to find the facts they may see and correct those they may change, without
learning about other members' private facts. They also need a clear answer when a source is
temporarily unavailable. A failure here could reveal private facts through a search, preview
or receipt, or make a passing fault look like a refusal.

## What it is responsible for

Keep private facts out of other members’ searches, previews and correction receipts.
Distinguish a temporary failure to fetch a source from a refusal to show it.

## Main files

- [Visibility](visibility.test.ts) covers scope selection, search order and changes to access.
- [Details](detail.test.ts) checks sources, missing keys and the size of a reply.
- [Turn previews](turn-preview.test.ts) check what a later assistant turn may use.
- [Corrections](correction.test.ts) cover competing revisions, interrupted writes and retries.

## How it connects

The tests create members, assistants and facts, then call Server over HTTP while it checks
membership and grants against real events.

The [HTTP fixture](../../support/memory/http/README.md) creates members, assistants and facts.
Server checks membership and grants against real events before returning any saved text.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/facts
```
