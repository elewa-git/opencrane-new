# Reports for Server

Describe what happened in a turn so Server can update the conversation.

## What it is responsible for

Keep reports in delivery order and avoid sending private command details to the
conversation.

## Main files

- [command-label.ts](command-label.ts) prepares an activity label.
- [command-redaction.ts](command-redaction.ts) withholds sensitive command details.
- [item-reports.ts](item-reports.ts) describes individual Codex operations.
- [Report fields](report-journal.types.ts) describe what can travel with a turn.
- [report-journal.ts](report-journal.ts) saves reports and replays unacknowledged entries.

## How it connects

The [server connection](../bridge/README.md) sends the reports. The [pressure
tests](../../test/bridge/report-pressure.test.ts) exercise delivery when a reader falls behind.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/approvals/tool-reports.test.ts
```
