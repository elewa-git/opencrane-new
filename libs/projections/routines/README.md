# Routine tables

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › Routine tables


**Showing saved routines and checking whether any exist**

A worker reads a saved routine change → **Update the routine tables** → A list or a review reads them

Members can still see routines that were saved before scheduling was switched off. An
administrator who removes a member or retires a provider also needs to know whether the
installation holds any routines. These tables answer both without reading the whole history.

## Where it fits

[Ops](../../../apps/ops/README.md) runs the updates and rebuilds. [Server](../../../apps/server/README.md)
reads the lists. Provider changes and the member inventory ask only whether a routine exists.

```mermaid
flowchart LR
  ops["Ops<br/>worker and replay"] -->|saved changes| tables["Routine tables"]
  tables -.-> state["Rebuilt routine state"]
  tables -.-> runner["Projections main<br/>runner"]
  server["Server<br/>routine lists"] -.-> tables
  providers["Provider changes"] -.->|any routines?| tables
  people["Member inventory"] -.->|any routines?| tables
```

### Business logic

```mermaid
flowchart TD
  decision{"Has the table caught up with the saved events?"} -->|Yes| yesPath["Answer from the table"]
  decision -->|No| noPath["Refuse to answer"]
```

- A review reports that there are no routines only when the table is up to date.
- Rebuilding restores the tables and never starts a routine.
- Readers and workers stay stopped until the whole rebuild has committed. An interrupted
  rebuild is rolled back.

## How to run or test it

The second command needs a disposable PostgreSQL database in `PG_TEST_URL` and the
[NATS test server](../main/README.robot.md#test-dependencies).

```sh
nice -n 10 npm run typecheck -w libs/projections/routines
nice -n 10 npx vitest run --maxWorkers=1 libs/projections/routines/test
```

[Source guide](src/README.md) · [Tests](test/README.md) · [Technical guide](README.robot.md)
