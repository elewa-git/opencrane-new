# Temporary desktop control

## What this is

Check who can take temporary control of a Computer and when the session must stop.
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
Computer stream. Control checks those saved replies before granting a
lease, the time during which one session can send input.

```mermaid
flowchart LR
  server["Server<br/>desktop route"] -.->|status or request| control["Control<br/>request and lease"]
  control -.-> viewing["Viewing<br/>desktop check"]
  control -.-> access["Conversations and People<br/>requester and permissions"]
  control -.-> store["Event Store"]
  bridge["Server<br/>chat bridge"] -.-> pausing["Pausing<br/>supervisor checks"]
  pausing -.-> store
  store -->|save and replay| history["NATS JetStream<br/>Computer and refusal records"]
```

## What it is responsible for

- Check that the member sent the last human message and still has permission.
- Show affected turns only to the requester.
- Recognise a repeated request or refusal without stopping work twice.
- Keep one writer session per assistant on this server and bound renewals by the original expiry.
- Keep the assistant paused when the session cannot confirm that input stopped.

## Processes it handles

**A member checks status.** Control reads the saved request and checks
chat access. Reading the result does not stop the assistant or grant control.

**A test sends a control request.** The command names the generation of the
Computer the member saw. Control records an accepted request on that Computer’s
stream. A refusal has its own record so it cannot interrupt work.

**A test returns the desktop.** The session stops accepting new input and
waits for pending input to finish. Repeating the command cannot extend
the original lease.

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
- [Source guide](src/README.md) maps the permission checks and the lease.
- [Control events](../../../events/computers/control/README.md) describe the saved changes.
- [Server tests](../../../../apps/server/test/computers/control/README.md) cover access and retries.
