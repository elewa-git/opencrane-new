# Computer reports

Save a Computer’s progress in the conversation and recognise messages it
sends again after a reconnect.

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

The [chat bridge](../bridge.ts) receives reports and acknowledges them after
the save. [Conversations](../../../../../libs/conversations/reports/README.md)
checks each report and chooses which fields may enter the event log. The
[receipt rules](../README.robot.md#computer-report-receipts) explain how
Server recognises a retry.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/reports
```
