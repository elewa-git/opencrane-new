# Reports for Server

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Inside an assistant computer](../README.md) › Reports for Server

**Getting a reply from an assistant**

Codex carries out an operation → **The computer saves a report** → Server updates the conversation

People following a conversation need to see what their assistant is doing. This code turns
activity on the computer into ordered reports, such as a short label for a command. It also
filters sensitive command details from those reports.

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

The server connection sends these reports, and Server uses them to update the conversation.

The [server connection](../bridge/README.md) sends the reports. The [pressure
tests](../../test/bridge/report-pressure.test.ts) exercise delivery when a reader falls behind.

### Business logic

```mermaid
flowchart TD
  decision{"Has Server acknowledged the report?"} -->|Yes| yesPath["Treat delivery as complete"]
  decision -->|No| noPath["Keep it for replay"]
```

- Reports stay in delivery order.
- Filtering a report does not hide everything that may be visible on the assistant's
  desktop.
- Each report is saved, and entries without an acknowledgement are replayed.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/approvals/tool-reports.test.ts
```
