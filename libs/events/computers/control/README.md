# Desktop control events

## What this is

Check transfers of desktop control, signed stop receipts and lease expiry.
A member needs a control lease to send keyboard or mouse input. A
[read-only view](../viewing/README.md) cannot grant that permission.

## Where it fits

The [Computer](../../../../apps/computer/src/supervisor/supervisor-stop.ts)
reports whether work stopped. [Server](../../../../apps/server/src/chat/bridge/bridge-control.ts)
checks the reply before a [control lease](../../../computers/viewing/src/control/writer-lease.ts)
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
nice -n 10 npx vitest run libs/events/computers/control/test libs/events/main/test/registry.test.ts
```

## Where to read more

- [Computer events](../README.md) separates desktop access from availability.
- [Source guide](src/README.md) lists the lease and receipt checks.
- [Control examples](test/README.md) cover renewals and closure.
- [Record formats](README.robot.md) describes required fields and earlier records.
