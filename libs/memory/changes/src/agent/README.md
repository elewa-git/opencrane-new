# Changes made by an assistant

[Memory changes](../../README.md) checks which facts the assistant saw
before it can use them in a write.

## What it is responsible for

Tie the request to the original person, turn and computer. A fact can
change between the initial read and the reply. Check the revisions and
the person's access again before returning a receipt.

## Main files

- [admission.types.ts](admission.types.ts) ties the request to the original turn and rights.
- [evidence.types.ts](evidence.types.ts) lists the fields a change must match.
- [evidence.ts](evidence.ts) matches the requester and the exact revisions the assistant saw.
- [lineage.ts](lineage.ts) checks that the turn is still open and its facts are current.
- [remember.ts](remember.ts) checks a new fact, saves it and confirms
  access before returning the receipt.

## How it connects

[Server](../../../../../apps/server/src/memory/README.md) verifies the
request from the Agent Gateway. [Recall](../../../recall/README.md)
checks the signed revisions. The [save command](../commands.ts) uses
the same event store and recovery file as a member's save.

## How to run or test it

Run the [Remember](../../../../../apps/server/test/memory/tools/remember-backend-delivery.test.ts),
[Correct](../../../../../apps/server/test/memory/delivery/correct-backend-delivery.test.ts)
and [Forget](../../../../../apps/server/test/memory/delivery/forget-backend-delivery.test.ts)
tests with the [Server services](../../../../../apps/server/README.md#how-to-run-or-test-it).
