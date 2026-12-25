# Private Recall receipts

Describe which private thread is waiting for permission to load tools.

## What it is responsible for

Keep the owner known to this Computer separate from the receipt that crosses the connection.
Only the local owner can check the grant. An incoming receipt alone cannot grant access.

## Main files

[catalogue.ts](catalogue.ts) checks the same order of tool definitions and permissions
before discovery and after a wait. Only allowed tools on the built-in Memory server qualify.

[receipts.types.ts](receipts.types.ts) ties the waiting thread to its receipt. The
[thread owner](../../turns/threads/thread-loads.types.ts) stays on this Computer.

## How it connects

[Private Recall](../private-recall.ts) sends the request. Server checks the same
[receipt fields](../../../../../libs/events/main/src/recall-receipt.ts) before it responds.

## How to run or test it

From the repository root, run the [preflight tests](../../../test/recall/private-recall-preflight.test.ts).

```sh
nice -n 10 npx vitest run apps/computer/test/recall/private-recall-preflight.test.ts
```
