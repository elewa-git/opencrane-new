# Private Recall receipts

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Inside an assistant computer](../../README.md) › [Private sessions](../README.md) › Private Recall receipts

**Running a private assistant session**

A private thread asks for Memory tools → **A receipt identifies the waiting thread** → The local owner checks the grant

A private session may need Memory tools, and permission must reach the exact thread that
asked. This folder describes the receipt sent between the computer and Server. The thread's
owner is known only on the computer and stays there.

## What it is responsible for

Keep the owner known to this Computer separate from the receipt that crosses the connection.
Only the local owner can check the grant. An incoming receipt alone cannot grant access.

## Main files

[catalogue.ts](catalogue.ts) checks the same order of tool definitions and permissions
before discovery and after a wait. Only allowed tools on the built-in Memory server qualify.

[receipts.types.ts](receipts.types.ts) ties the waiting thread to its receipt. The
[thread owner](../../turns/threads/thread-loads.types.ts) stays on this Computer.

## How it connects

Private Recall sends the request, and Server checks the same receipt fields before it
responds.

[Private Recall](../private-recall.ts) sends the request. Server checks the same
[receipt fields](../../../../../libs/events/memory/recall/src/recall-receipt.ts) before it responds.

### Business logic

- Only the local owner can check the grant, so an incoming receipt alone gives no access.
- Tool definitions and permissions must keep the same order before discovery and after a
  wait.

## How to run or test it

From the repository root, run the [preflight tests](../../../test/recall/private-recall-preflight.test.ts).

```sh
nice -n 10 npx vitest run apps/computer/test/recall/private-recall-preflight.test.ts
```
