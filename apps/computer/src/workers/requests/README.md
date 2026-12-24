# Worker requests

Check a single package or repository request against its saved approval.

## What it is responsible for

Reject unexpected arguments or destinations and refuse any expired or
reused approval. A valid request can describe a plan. The installed
Computer still refuses worker execution.

## Main files

[The request reader](worker-request.ts) matches a bounded frame against a
registration supplied by the supervisor. The [registration types](worker-request.types.ts)
keep the caller and the approval tied to that operation.

## How it connects

[Executor requests](../../executor/README.md) supply the start method and workspace path.
[Registration storage](../worker-registrations.ts) owns one-use approval.
[Input preparation](../worker-input.ts) can claim the checked bytes once.
The [worker dispatcher](../worker-dispatch.ts) checks readiness before a
test can exercise the plan.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/computer/test/workers/worker-request.test.ts
```
