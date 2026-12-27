# Worker requests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Inside an assistant computer](../../README.md) › [Worker operations](../README.md) › Worker requests

**Installing packages and downloading repositories**

Read one worker request → **Match it to its approval** → Refuse installed worker execution

Approval to fetch one package should never stretch to cover a different one. This step
compares a single package or repository request with its saved approval. A match can
describe a plan, although the installed Computer still refuses to run it.

## What it is responsible for

Reject unexpected arguments or destinations and refuse any expired or
reused approval. A valid request can describe a plan. The installed
Computer still refuses worker execution.

## Main files

[The request reader](worker-request.ts) matches a bounded frame against a
registration supplied by the supervisor. The [registration types](worker-request.types.ts)
keep the caller and the approval tied to that operation.

## How it connects

The worker dispatcher checks readiness before a test exercises the plan, and input
preparation can claim the checked bytes once.

[Executor requests](../../executor/README.md) supply the start method and workspace path.
[Registration storage](../worker-registrations.ts) owns one-use approval.
[Input preparation](../worker-input.ts) can claim the checked bytes once.
The [worker dispatcher](../worker-dispatch.ts) checks readiness before a
test can exercise the plan.

### Business logic

```mermaid
flowchart TD
  decision{"Matches a current approval?"} -->|Yes| yesPath["Describe the plan"]
  decision -->|No| noPath["Reject the request"]
```

- Unexpected arguments or destinations are rejected.
- Expired or reused approvals are refused.
- The caller and the approval stay tied to the same operation.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/computer/test/workers/worker-request.test.ts
```
