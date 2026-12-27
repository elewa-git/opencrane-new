# Computer reports

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Conversation tests](../../README.md) › [Computer bridge lifetime](../README.md) › Computer reports

**Running an assistant's turn**

Receive a Computer report → **Sort private from shared** → Save to the conversation

As a Computer works, it sends reports that may end up in the conversation. These tests check
which reports can be saved together, which details stay private and when pending replies
must be cleared. A failure could mean that private output reaches the chat, or that an old
reply lingers when it should have been removed.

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

Bridge fixtures send the reports from the Computer's side, and maintainers check what Server
saves.

[Bridge fixtures](../../../support/bridge/README.md) let tests control the Computer side of
the connection.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/reports
```
