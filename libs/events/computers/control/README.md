# Desktop control events

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Computer events](../README.md) › Desktop control events

**Recording control of a Computer desktop**

Record the control request → **Check the signed stop receipt** → Record the lease and its end

## What this is

This package defines and checks the fields of saved control records. They cover the request,
the signed proof that the Computer stopped working and the control lease, which is limited
in time. Ordinary use allows read-only watching, so watching must never grant control.

## Where it fits

The [Computer](../../../../apps/computer/src/supervisor/supervisor-stop.ts)
reports whether work stopped. [Server](../../../../apps/server/src/chat/bridge/bridge-control.ts)
checks the reply before a [control lease](../../../computers/control/leases/src/writer-lease.ts)
can begin. The [event registry](../../main/src/registry.ts) checks saved records
during writes and replay. These checks run in memory.

```mermaid
flowchart LR
  computer["Computer<br/>stops work"] -.-> proof["Stop proof<br/>receipt fields"]
  server["Server<br/>checks the reply"] -.-> proof
  writer["Computers<br/>lease changes"] -.-> control["Control<br/>event checks"]
  registry["Events<br/>save and replay"] -.-> control
  control -.-> proof
  control -.-> definitions["Definitions<br/>event records"]
  control -.-> fields["Fields<br/>identifiers"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Did the proxy confirm closure?"} -->|Yes| yesPath["Record a confirmed end"]
  decision -->|No| noPath["Record an uncertain outcome"]
```

- Renewing a control lease cannot extend its original expiry time.

<details>
<summary>Technical details</summary>

Check transfers of desktop control, signed stop receipts and lease expiry.
A member needs a control lease to send keyboard or mouse input. A
[read-only view](../viewing/README.md) cannot grant that permission.

</details>

## What it is responsible for

- Match a request, a pause and a lease to the same Computer generation.
- Keep a confirmed end distinct from a request whose final outcome is uncertain.
- Give the supervisor and Server the same names for stop messages.

## Processes it handles

A member asks to take control. The Computer pauses the affected turns and
reports the result. The service can grant a lease after verifying the receipt.
A renewal cannot extend the original expiry. If the proxy cannot confirm
closure, the event records the uncertainty.

## How to run or test it

Use the request checks when reading saved control history.

```ts
import { takeoverRequestedDataSchema } from '@opencrane/events-computers-control/control';

const missingRequest = takeoverRequestedDataSchema.safeParse({});
```

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-computers-control
nice -n 10 npx vitest run libs/events/computers/control/test tests/events/contracts/test/registry.test.ts
```

## Where to read more

- [Computer events](../README.md) separates desktop access from availability.
- [Source guide](src/README.md) lists the lease and receipt checks.
- [Control examples](test/README.md) cover renewals and closure.
- [Record formats](README.robot.md) describes required fields and earlier records.
