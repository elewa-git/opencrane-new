# Temporary desktop control

## What this is

Check who can request temporary control of a Computer and recover earlier decisions.
A member who asked an assistant to do the work can request control of its
desktop. Only one session can send input. Taking control remains switched
off in normal use.

## Where it fits

This part of [desktop control](../README.md) runs in Server. The
[HTTP route](../../../../apps/server/src/computers/takeover-routes.ts)
checks the session before it asks for status or passes a request to Control.
Control reuses [Viewing](../../viewing/README.md) to check desktop access.
It also checks who asked for the work and whether the member can still
operate that Computer.

[Pausing](../pausing/README.md) records the supervisor’s replies on the same
Computer stream. [Leases](../leases/README.md) checks those saved replies before
allowing a session to send input.

```mermaid
flowchart LR
  server["Server<br/>desktop route"] -.->|status or request| control["Control<br/>request and status"]
  control -.-> viewing["Viewing<br/>desktop check"]
  control -.-> access["Conversations and People<br/>requester and permissions"]
  control -.-> lease["Leases<br/>temporary input"]
  control -.-> store["Event Store"]
  lease -.-> store
  pausing["Pausing<br/>supervisor checks"] -.-> store
  store -->|save and replay| history["NATS JetStream<br/>Computer and refusal records"]
```

## What it is responsible for

- Check that the member sent the last human message and still has permission.
- Show affected turns only to the requester.
- Recognise a repeated request or refusal without stopping work twice.
- Check the member’s access again before asking Leases to allow input.

## Processes it handles

**A member checks status.** Control reads the saved request and checks
chat access. Reading the result does not stop the assistant or grant control.

**A test sends a control request.** The command names the generation of the
Computer the member saw. Control records an accepted request on that Computer’s
stream. A refusal has its own record so it cannot interrupt work.

**A test returns the desktop.** Control checks the requester again and asks
Leases to close the current writer. A repeated request cannot extend the
original lease.

## How to run or test it

Run from the repository root with the [Server test services](../../../../apps/server/test/README.md).

```sh
nice -n 10 npm run typecheck -w @opencrane/computers-control
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/control
```

The route can read status while requests remain disabled.

```ts
import { controlStatus } from '@opencrane/computers-control/request';

const status = await controlStatus(options, memberId, conversationId, false);
```

## Where to read more

- [Control contracts](README.robot.md) list the private operations and timing limits.
- [Source guide](src/README.md) maps the permission checks and retries.
- [Control events](../../../events/computers/control/README.md) describe the saved changes.
- [Server tests](../../../../apps/server/test/computers/control/README.md) cover access and retries.
