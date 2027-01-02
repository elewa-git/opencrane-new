# Protecting facts already supplied to a turn

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Private facts after delivery](../README.md) › Protecting facts already supplied to a turn

**Keeping facts private during a turn**

Assistant loads a fact → **Check the reason for withdrawal** → Server stops the turn

A fact can be corrected, deleted or expire after an assistant has received it, and the
assistant should not carry on using it. These checks compare the reason for withdrawal with
the event log and limit its effect to the original turn.

## What it is responsible for

Check the reason for withdrawal against the event log. Limit the change
to the original turn. A delay in applying a permission update does
not by itself prove that someone lost access.

## Main files

- [report-memory.ts](report-memory.ts) checks that the session may publish a private report.
- [watch-revisions.ts](watch-revisions.ts) follows changes to the revisions loaded by the turn.
- [access-loss.ts](access-loss.ts) checks saved membership and permissions.
- [stop.ts](stop.ts) matches the saved event to the original private turn.
- [invalidation.ts](invalidation.ts) checks corrections, deletions and expiry.
  It records withdrawal and recovers a receipt after a lost reply.
  [Receipt choices](../README.robot.md#receipts) explain when the watcher can advance.
- [withdrawal-evidence.logic.ts](withdrawal-evidence.logic.ts) decides whether a change affects the turn.
- [withdrawal-request.schema.ts](withdrawal-request.schema.ts) checks the request.
- [models](models/README.md) describes the request and the services that check it.

## How it connects

Server requests a check while a private reply can still be shown, then sends Stop after
seeing the saved withdrawal.

[Server](../../../../apps/server/src/memory/README.md) asks for a check
while a private reply can still be shown. [Conversations](../../../conversations/main/README.md)
supplies the saved turn. [Models](../../../models/README.md) checks
the revisions and permissions. Server sends Stop to the matching computer
after it sees the saved withdrawal.

### Business logic

- A slow permission update does not by itself prove lost access, so saved membership and
  permissions are checked.
- A lost reply can be recovered from the recorded withdrawal receipt.
- Private reports are checked against the session's right to publish them.

<details>
<summary>Technical details</summary>

[Turn privacy](../README.md) can stop an assistant using a fact it already received.

</details>

## How to run or test it

Run the [withdrawal tests](../../../../apps/server/test/memory/requests/memory-invalidation.test.ts)
and the [access tests](../../../../apps/server/test/memory/delivery/access/README.md)
with the [Server services](../../../../apps/server/README.md#how-to-run-or-test-it).
