# Delivering gateway settings

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool catalogue](../../README.md) › [Source](../README.md) › Delivering gateway settings

**Publishing a tool list**

Prepare the reviewed settings → **Load them into the gateway** → Confirm the loaded version

A newly published list has no effect on assistants until the running gateway has loaded it.
The delivery worker installs the settings, then checks that the gateway process is using
that exact version.

## What it is responsible for

Build a route for each reviewed server and limit it to the tools the review allows.
Keep the current file until the replacement has passed its final checks. A gateway
restart clears the confirmation, even when the saved list is unchanged.
[Event Store receipts](../../../../event-store/receipts/README.md) tell the worker
when the observation is saved and when it must check again.

## Main files

- [report-check.ts](report-check.ts) keeps the cause of a failed scheduled check.
- [configuration-worker.ts](configuration-worker.ts) checks the lease before each delivery.
- [gateway-renderer.ts](gateway-renderer.ts) checks the routes and calculates their digest.
- [Delivery options](gateway-delivery.types.ts) identify the child process and its lease.
- [gateway-delivery.ts](gateway-delivery.ts) installs the file and checks the running process.

## How it connects

The models process runs the delivery worker, and its saved confirmation shows which list the
gateway has loaded. Each tool request is still checked separately against the current list.

[Ops](../../../../../apps/ops/src/worker.ts) prepares the reviewed list in the silo event log.
The [worker](configuration-worker.ts) runs in the
[models process](../../../../../apps/server/src/models-main.ts). Both workers take the
same PostgreSQL lock so an older list cannot replace a newer one.

The gateway answers a local check. Save that confirmation in NATS JetStream
and check the source records again. [Admission](../../../../models/main/src/admission/gateway-admission.ts)
still checks each tool request against the current list. Replay never installs a file.

### Business logic

```mermaid
flowchart TD
  decision{"Did the gateway load these exact settings?"} -->|Yes| yesPath["Save the confirmation"]
  decision -->|No| noPath["Keep the tools unavailable"]
```

- The current file stays in place until its replacement passes the final checks.
- A shared lock prevents an older list from replacing a newer one.

<details>
<summary>Technical details</summary>

Give the running Agent Gateway the list an administrator published.
Check that this process loaded those exact settings before an assistant can use them.

</details>

## How to run or test it

Follow the [test setup](../../README.robot.md#gateway-preparation), then run
`nice -n 10 npx vitest run libs/models/main/test/gateway-delivery.test.ts`.
The [renderer tests](../../test/gateway-renderer.test.ts) also check rejected routes and headers.
