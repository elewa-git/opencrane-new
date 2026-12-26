# Change history

This page shows saved organisation changes and their observed results.
People can also read the action history for a conversation they may open.

## What it is responsible for

- Shows a decision beside what was later observed.
- Filters and loads older records without repeating a change.
- Groups related changes so each family shows all of its saved event types.
- Opens one record's evidence at a time. An admin can see the reported charge
  for that turn in Change history. A member's action history keeps the amount private.
- Returns focus to the selected row through the [dialog store](../../../../../state/dialogs/README.md).
  Losing access cancels that action.
- Shows membership, publication and delegation facts that the server permits.
- Shows memory work as metadata without fact text.
- Names each saved routine stage without showing instructions or output.
- Keeps loaded records during a temporary failure and clears them when access ends.

## Main files

| File | What it does |
| --- | --- |
| [History](audit.component.ts) | Shows the list and manages focus inside the evidence dialog. |
| [Template](audit.component.html), [styles](audit.component.css) | Draw the filters, list and detail panel. |

## How it connects

The [history store](../../../../../state/record/README.md) asks the server for
permitted records and keeps the filters for this visit. The
[display choices](../../../../../state/record/audit-display.ts) follow the
same contract as the replies. The server checks access before each reply.

```mermaid
flowchart LR
  website[Website] --> history[Change history]
  website --> organisation[Organisation pages]
  history --> store[History store]
  store -->|reads changes and turn spending| server[Server history read]
  server --> records[Saved event records]
```

[Page selection](../../../README.md) opens Change history.
[The server](../../../../../../server/README.md) supplies safe records.

### Where to read more

[README.robot.md](README.robot.md) records the API, access and capture details.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/record/history/*.spec.ts'
```
