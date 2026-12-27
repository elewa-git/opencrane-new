# Pausing for desktop control

## What this is

Check that a Computer has stopped work before a member takes control of its desktop.
The Computer’s supervisor first confirms that the affected work stopped.
A second reply must show that the desktop is idle too. Temporary control remains
switched off in normal use.

## Where it fits

This part of [desktop control](../README.md) runs inside Server.
The [chat bridge](../../../../apps/server/src/chat/bridge/bridge-control.ts)
communicates with the supervisor. Pausing checks each reply and uses
[Event Store](../../../event-store/main/README.md) to record the outcome on the
Computer’s stream. [Viewing](../../viewing/README.md) checks who may request
control and whether a session can send input.

```mermaid
flowchart LR
  supervisor["Computer supervisor"] -->|stop receipts| bridge["Server<br/>chat bridge"]
  bridge -.->|verify and record| pausing["Pausing"]
  watcher["Server<br/>deadline watcher"] -.->|record a timeout| pausing
  poll["Server<br/>bridge poll"] -.->|forget a finished request| pausing
  pausing -.-> events["Control events"]
  pausing -.-> store["Event Store"]
  store -->|save and read back| history["NATS JetStream<br/>computer history"]
```

## What it is responsible for

- Check the Computer generation, Pod identity, request and affected turns.
- Confirm that both replies came from the same supervisor.
- Keep the original time limit across polls and reconnects on the same server.
- Record a timeout while the request is still pending.
- Verify that the saved event contains the checked fields.

## Processes it handles

**The member requests control.** Server asks the supervisor to stop work.
A valid first reply allows Server to record that execution stopped. The next
reply must also confirm an empty desktop before Server can record a full pause.

**The Computer stops replying.** The [deadline watcher](../../../../apps/server/src/chat/bridge/bridge-deadline.ts)
can record failure even when the connection is gone. Reconnecting cannot give
a pending request another thirty seconds.

## How to run or test it

Run from the repository root with the [NATS test server](../../../../scripts/fetch-nats.sh).

```sh
nice -n 10 npm run typecheck -w @opencrane/computers-control-pausing
nice -n 10 npx vitest run apps/server/test/conversations/bridge/bridge-pausing.test.ts
nice -n 10 npx vitest run apps/server/test/conversations/bridge/access/bridge-deadline.test.ts
```

In the bridge or its deadline watcher, use the saved request to check the time left.

```ts
import { pauseTimeRemaining } from '@opencrane/computers-control-pausing/observation';

const remainingMs = pauseTimeRemaining(store, silo, control);
```

## Where to read more

- [Receipt and time checks](README.robot.md) lists the private callers and limits.
- [Source guide](src/README.md) identifies each operation.
- [Control events](../../../events/computers/control/README.md) describes the saved fields.
