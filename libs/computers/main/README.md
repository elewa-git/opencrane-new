# Computer operations for applications

## What this is

Give Server and Ops one place to import computer and desktop operations.
When someone sends a message, Server may need to wake the assistant's
computer. If the member opens a live view, Server also needs to keep that
connection read-only. Both operations are available from this package.

## Where it fits

Use this [Computers](../README.md) entry point for lifecycle and viewing.
The web settings route calls [Destinations](../destinations/README.md) directly.
The [Ops worker](../../../apps/ops/src/worker.ts) imports the background jobs
and watches the running computers. The [chat bridge](../../../apps/server/src/chat/bridge-conversation.ts)
requests a wake-up. The [desktop route](../../../apps/server/src/computers/view.ts)
asks Viewing who may watch before connecting the viewer.

The code runs inside each caller. [Lifecycle](../lifecycle/README.md) follows
saved computer changes and works with Kubernetes. [Viewing](../viewing/README.md)
checks desktop traffic and captures pictures. This package adds no process
or storage of its own.

```mermaid
flowchart LR
  server["apps/server<br/>chat and desktop requests"] -.-> main["libs/computers/main<br/>public computer operations"]
  ops["apps/ops<br/>background workers"] -.-> main
  main -.-> lifecycle["libs/computers/lifecycle<br/>computer state, activity and departures"]
  server -.->|checks access| viewing
  main -.-> viewing["libs/computers/viewing<br/>desktop traffic and screenshots"]
```

## What it is responsible for

- Expose computer claims, wake-ups, pauses and activity checks.
- Expose the desktop streams, screenshot reader and temporary control operations.
- Keep Server and Ops independent of the files that implement each operation.

## Processes it handles

**A member returns to a quiet chat.** Server calls `resumeComputer` for
the assistant if its computer has paused. Lifecycle checks the saved state.
A missing computer cannot receive a pass.

**A member leaves.** [Ops](../../../apps/ops/src/departure-cleanup.ts) asks
[Lifecycle](../lifecycle/src/departure.ts) to pause only that member's
personal computers. A busy computer leaves the job open for a retry.

**A member saves a screenshot.** The [screenshot route](../../../apps/server/src/computers/screenshots.ts)
passes an authorised connection to `captureDesktop`. Viewing returns a
complete picture or fails the capture. Server scans the picture and checks
access again before it saves the file.

## How to run or test it

Run from the repository root. The [wake-up tests](../../../apps/ops/test/computers/wake.test.ts)
and [control tests](../../../apps/server/test/computers/control/writer-lease.test.ts) use a local
NATS server. Install its binary first with [`sh scripts/fetch-nats.sh`](../../../scripts/fetch-nats.sh).

```sh
nice -n 10 npm run typecheck -w @opencrane/computers
nice -n 10 npx vitest run apps/ops/test/computers/wake.test.ts apps/server/test/computers/control/writer-lease.test.ts
```

Ops supplies its event store when it registers the jobs for a new assistant
and its computer.

```ts
import { lifecycleHandlers } from '@opencrane/computers';

const jobs = lifecycleHandlers(commands.store);
```

## Where to read more

- [Public exports](src/index.ts) lists the names available to applications.
- [Package contracts](README.robot.md) link each operation to the package that implements it.
- [Why an assistant has its own disk](../../../docs/adr/0006-computer-disk-and-live-view.md) explains storage and viewing.
