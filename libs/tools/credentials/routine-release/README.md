# Company release for saved routines

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool credentials](../README.md) › Company release for saved routines

**Checking an existing routine before it uses a shared company account**

A saved routine run reaches a tool call → **Check the run, its owner and the company account** → The release check continues or refuses

A shared account carries more risk when nobody is present to approve its use. These checks tie
a release to the exact run that was admitted. New scheduling is switched off, so they apply only
to routines that already exist.

## Where it fits

[Credential release](../release/README.md) asks this package for the evidence behind a
company call. It reads the saved events and asks [Routines](../../../routines/company-approval/README.md)
to match the owner's decision and the original run. Approver has no role in sending the call.

```mermaid
flowchart LR
  release["Credential release"] -->|company release| checks["Check the account and tool"]
  checks -->|read history| history["Event store"]
  checks -->|match the call with saved events| routines["Routines"]
  checks -.-> company["Company account checks"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Do the run, owner and account match the saved release?"} -->|Yes| yesPath["Return the checked facts"]
  decision -->|No| noPath["Refuse the release"]
```

- A stopped, finished or different run is refused, even after approval.
- The tool must still be published. Its permissions must fit both the original run
  and the current company account.
- The company account and its opt-in must match the saved review.
- The package returns facts. It never reads a credential or starts a routine.

## How to run or test it

The [Server broker test](../../../../apps/server/test/routines/delivery/routine-company-broker.test.ts)
covers these checks with saved runs.

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/routine-release
```

[Source guide](src/README.md) · [Technical guide](README.robot.md)
