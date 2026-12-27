# Company release for saved routines

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool credentials](../README.md) › Company release for saved routines


**Checking an existing routine before it uses a shared company account**

A saved routine run reaches a tool call → **Check the run, its owner and the company account** → The release check continues or refuses

A shared account carries more risk when nobody is present to approve its use. These checks tie
a release to the exact run that was admitted. New scheduling is switched off, so they apply only
to routines that already exist.

## Where it fits

[Credential release](../release/README.md) is the only caller. Approver decides permission
without importing this package.

```mermaid
flowchart LR
  release["Credential release"] -->|company release| checks["Saved routine checks"]
  checks -.-> state["Rebuilt routine state"]
  checks -.-> authz["Authz<br/>run and member access"]
  checks -.-> company["Company account checks"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Do the run, owner and account match the saved release?"} -->|Yes| yesPath["Return the checked facts"]
  decision -->|No| noPath["Refuse the release"]
```

- A stopped, finished or different run is refused.
- The company account and its opt-in must match the saved review.
- The package returns facts. It never reads a credential or starts a routine.

## How to run or test it

The [Server broker test](../../../../apps/server/test/routines/delivery/routine-company-broker.test.ts)
covers these checks with saved runs.

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/routine-release
```

[Source guide](src/README.md) · [Technical guide](README.robot.md)
