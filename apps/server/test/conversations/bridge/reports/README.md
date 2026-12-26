# Computer reports

Trace a Computer report from its socket to the saved conversation.

## What it is responsible for

Check which reports can be saved together, what remains private and when pending replies
must be cleared.

## Main files

- [bridge-report-kind.test.ts](bridge-report-kind.test.ts)
- [report-batch.test.ts](report-batch.test.ts)
- [tool-reports.test.ts](tool-reports.test.ts)
- [private-output-cleanup.test.ts](private-output-cleanup.test.ts)
- [bridge-credentials.test.ts](bridge-credentials.test.ts)

## How it connects

[Bridge fixtures](../../../support/bridge/README.md) let tests control the Computer side of
the connection.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/reports
```
