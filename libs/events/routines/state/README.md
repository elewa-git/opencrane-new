# Rebuilt routine state

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Routine records](../README.md) › Rebuilt routine state


**Finding out what a saved routine was allowed to do and whether a run is open**

Read a routine's saved changes in order → **Rebuild its definition, controls and run** → The caller makes its own decision

Removing a member or stopping a budget must take account of a routine that is still running.
This package rebuilds that picture from the saved records.

## Where it fits

Authz checks turns against the result, Budgets looks for work to stop, and Projections fills the
routine tables. Ops and Server read it before they act on a saved run.

```mermaid
flowchart LR
  authz["Authz<br/>turn checks"] -.-> state["Rebuilt routine state"]
  budgets["Budgets<br/>stops"] -.-> state
  tables["Projections<br/>routine tables"] -.-> state
  apps["Ops and Server"] -.-> state
  state -.-> records["Routine record definitions"]
  state -.-> parser["Event parser"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the change follow from the saved state?"} -->|Yes| yesPath["Apply it once"]
  decision -->|No| noPath["Refuse it and keep the previous state"]
```

- A repeated event leaves the state unchanged.
- An open run stays recorded when the routine is paused, updated or retired.
- The first recorded finish is kept.
- The result never makes a routine available to run.

## How to run or test it

```sh
nice -n 10 npm run typecheck -w libs/events/routines/state
nice -n 10 npx vitest run --maxWorkers=1 libs/events/routines/state/test
```

[Source guide](src/README.md) · [Tests](test/README.md) · [Technical guide](README.robot.md)
