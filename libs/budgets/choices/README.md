# Spending choices

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Budgets](../README.md) › Spending choices

**Managing spending limits**

Open spending settings → **Choose a payer or assistant** → Save the limit

## What this is

An administrator setting a limit needs a list of groups and shared assistants that can still
receive one. A choice may change while the list is open, for example when an assistant's
computer retires. This package checks the choice when the list is shown and again when the
limit is saved.

## Where it fits

Within [Budgets](../README.md), the [Server route](../../../apps/server/src/models/budget-choices.ts)
asks for one page at a time. PostgreSQL supplies candidates. Saved events
show which ones still qualify. The [budget page reader](../pages/README.md) supplies
the spending limits. [Assistant records](../../events/agents/main/README.md) identify
the owner and saved settings. [Computer records](../../events/computers/README.md)
show when a Computer was retired. The [signed command handler](../../models/main/src/budgets/budget-config.ts)
checks the choice again before asking the writer to save a change.

```mermaid
flowchart LR
  server["Server"] -.-> choices["Spending choices"]
  handler["Signed command handler"] -.-> choices
  choices -.-> candidates["Directory projections"]
  choices -.-> pages["Budget pages"]
  choices -.-> events["Event Store"]
  choices -.-> checks["Assistant, team and Computer records"]
```

### Business logic

- Shared assistants appear only while they are active, their group exists and their computer
  has not retired.
- A zero limit, a missing limit and a failed lookup are shown as different results.
- If a change was saved but its reply was lost, the writer can return the original receipt.
- The caller checks that the administrator still has access before returning a page or
  saving a new choice, and listing a payer gives no permission to use it.

<details>
<summary>Technical details</summary>

Find eligible payers and shared assistants for a spending limit.

An administrator can set a limit for a group or an assistant and choose
the default payer for the silo. A choice can change between opening the
list and saving the limit. Check it at both points.

</details>

## What it is responsible for

- List groups and active shared assistants whose group still exists and whose
  computer has not retired.
- Show the difference between a zero limit, a missing limit and a failed lookup.
- Identify which saved records must stay current while a change is made.

## Processes it handles

An administrator chooses a shared assistant. If its computer has since
retired, the save fails. If the change already went through but the reply
was lost, the writer can return the original receipt.

The caller checks current administrator access before returning a page or
saving a new choice. Listing a payer does not grant permission to use it.

## How to run or test it

Run from the repository root. The route tests use local NATS and start
PostgreSQL and OpenFGA in Docker.

```sh
nice -n 10 npm run typecheck -w @opencrane/budgets-choices
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/admission/budget-choices.test.ts
```

Use the authenticated silo's page options and the validated query. Check
current access before returning any rows, even after a failed lookup.

```ts
import { loadPage } from '@opencrane/budgets-choices';

const page = await loadPage(options, query);
```

## Where to read more

See [the source guide](src/README.md), [eligibility rules](README.robot.md)
and [limit receipts](../ceilings/README.md).
