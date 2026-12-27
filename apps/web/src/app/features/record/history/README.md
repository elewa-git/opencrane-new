# Change history

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Record](../README.md) › Change history

**Reviewing past decisions**

Filter the list of changes → **Compare each decision with its result** → Open one record's evidence

When someone asks who changed a setting or whether it worked, this page gives them the saved
record. It shows each organisation change beside what was later observed. People can also
read the action history of a conversation they may open.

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

The history store asks the server for permitted records and keeps the filters during the
visit.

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

### Business logic

```mermaid
flowchart TD
  decision{"Has access ended?"} -->|Yes| yesPath["Clear the loaded records"]
  decision -->|No| noPath["Keep records available"]
```

- Admins can see a turn's reported charge in Change history, while a member's action history
  keeps the amount private.
- Memory and routine records leave out fact text, instructions and output.
- Loaded records stay visible during a temporary failure and are cleared when access ends.

### Where to read more

[README.robot.md](README.robot.md) records the API, access and capture details.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/record/history/*.spec.ts'
```
