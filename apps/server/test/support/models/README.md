# Personal plan chat fixtures

Follow a signed-in member from a plan offer to a completed reply.

## What it is responsible for

Confirm the offer, start the saved turn and submit the same reports a
Computer would send. Other tests can interrupt the turn or exhaust a
spending limit before a follow-up message.

## Main files

[Plan chats](private-plan-chats.ts) runs the request and handles provider replies.
[Message fields](private-plan-chats.types.ts) include invalid choices used to
check that the server refuses a copied plan reference.

## How it connects

[Plan tests](../../models/plans/README.md) choose the provider and member.
The [server routes](../../../src/models/README.md) check the real session and
offer before the test simulates the provider’s response.

## How to run or test it

With the Server test services available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/plans
```
