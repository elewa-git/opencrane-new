# Company approval for a saved run

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Saved routines](../README.md) › Company approval

Read the saved events → **Match the run and the owner's approval to the call** → Check the account and live access

A person who approves one tool call for an assistant should be able to stop the run
before the call goes out. A different run cannot use that approval either.

## Where it fits

[Tools](../../tools/credentials/routine-release/README.md) passes the saved events and
the proposed release to these checks. They run in memory and have no access to a credential.

```mermaid
flowchart LR
  tools["Tools"] -->|routine history| run["Check the open run"]
  tools -->|approval history| approval["Check the owner's decision"]
  run -.-> replay["Authz routine replay"]
  approval -.-> events["Approval records"]
```

### Business logic

```mermaid
flowchart TD
  owner{"Did the owner approve this call for a single use?"} -->|No| stop["Refuse release"]
  owner -->|Yes| run{"Is the same run still active and admitted?"}
  run -->|No| stop
  run -->|Yes| check["Tools checks the current account and permission"]
```

- Refuse a missing, repeated or changed approval. The tool, arguments, account and
  person making the decision must match.
- Refuse a stopped, paused or finished run. Compare the assistant, payer and account
  with the definition saved when this run began.
- Return the permissions agreed at the start of the run. Tools checks that the current
  account still grants the permissions required for the call.

## How to run or test it

In the [release reader](../../tools/credentials/routine-release/src/routine-company-release.ts),
use the complete history of one run's routine to find the original permissions.

```ts
import { approvedRunScopes } from '@opencrane/routines-company-approval/run';

const scopes = approvedRunScopes(rows, release);
```

From the repository root, check the package and then run the
[broker tests](../../../apps/server/test/routines/delivery/routine-company-broker.test.ts)
with the NATS, PostgreSQL and OpenFGA fixtures. A stop after approval must leave no release receipt.

```sh
nice -n 10 npm run typecheck -w libs/routines/company-approval
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/delivery/routine-company-broker.test.ts
```

[Source guide](src/README.md) · [Technical guide](README.robot.md)
