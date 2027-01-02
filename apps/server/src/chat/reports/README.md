# Computer reports

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Chat](../README.md) › Computer reports

**Saving an assistant's progress**

Assistant produces some work → **Save its report once** → Confirm it to the computer

As an assistant works, its computer sends back reports of what it has done. This part saves
that progress in the conversation and recognises reports sent again after a dropped
connection.

## What it is responsible for

Check that a report belongs to the connected assistant and the saved turn.
Match repeated reports to their receipts. Keep every receipt when several
pieces of text share one event.

## Main files

[Report handling](reports.ts) checks sequence numbers, writes each event
and confirms the save. [Replay checks](report-replay.ts) compare the original
report with the saved receipt, even if a retry uses a different batch.
[Connection details](reports.types.ts) describe the
Computer, pending batches and the result of each write. They also keep
the verified author with a file publication and track permission checks
until [private output](../live/private-output.ts) can be sent.
[Delivery handlers](report-delivery.types.ts) describe the work the bridge
can release once it has saved a report from this connection.

## How it connects

The chat connection passes each report here and confirms it to the computer after the save.

The [chat bridge](../bridge.ts) receives reports and acknowledges them after
the save. [Conversations](../../../../../libs/conversations/reports/README.md)
checks each report and chooses which fields may enter the event log. The
[receipt rules](../README.robot.md#computer-report-receipts) explain how
Server recognises a retry.

### Business logic

- Every report must belong to the connected assistant and the saved turn.
- Repeated reports are matched to their original receipts, even when they arrive in a
  different batch.
- Each receipt is kept when several pieces of text share one event.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/reports
```
