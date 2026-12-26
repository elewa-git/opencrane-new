# Withdrawing facts from a turn

[Recall](../../README.md) can stop an assistant using a fact it already received.

## What it is responsible for

Check the reason for withdrawal against the event log. Limit the change
to the original turn. A delay in applying a permission update does
not by itself prove that someone lost access.

## Main files

- [access-loss.ts](access-loss.ts) checks saved membership and permissions.
- [stop.ts](stop.ts) matches the saved event to the original private turn.
- [invalidation.ts](invalidation.ts) checks corrections, deletions and expiry.
  It records withdrawal and recovers a receipt after a lost reply.

## How it connects

[Server](../../../../../apps/server/src/memory/README.md) asks for a check
while a private reply can still be shown. [Conversations](../../../../conversations/main/README.md)
supplies the saved turn. [Models](../../../../models/main/README.md) checks
the revisions and permissions. Server sends Stop to the matching computer
after it sees the saved withdrawal.

## How to run or test it

Run the [withdrawal tests](../../../../../apps/server/test/memory/requests/memory-invalidation.test.ts)
and the [access tests](../../../../../apps/server/test/memory/delivery/access/README.md)
with the [Server services](../../../../../apps/server/README.md#how-to-run-or-test-it).
