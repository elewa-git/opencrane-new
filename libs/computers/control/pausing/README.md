# Pausing for desktop control

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Computers](../../README.md) › [Desktop control](../README.md) › Pausing for desktop control

**Taking over an assistant's desktop**

Server asks the supervisor to stop work → **Supervisor confirms work stopped, then an idle desktop** → Pausing saves the checked outcome

## What this is

Before a member uses an assistant's desktop, Server needs evidence that the assistant is no
longer using it. Pausing checks two replies from the Computer's supervisor, first that work
stopped and then that the desktop is idle. Temporary control remains switched off in normal
use.

## Where it fits

This part of [desktop control](../README.md) runs inside Server.
The [chat bridge](../../../../apps/server/src/chat/bridge/bridge-control.ts)
communicates with the supervisor. Pausing checks each reply and uses
[Event Store](../../../event-store/main/README.md) to record the outcome on the
Computer’s stream. [Control](../main/README.md) checks who may request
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

### Business logic

- Each reply must match the Computer generation, Pod identity, request and affected turns.
- Both replies must come from the same supervisor.
- Polling or reconnecting to the same server keeps the original time limit.
- If the Computer stops replying, Server's deadline watcher can record a timeout for a
  pending request even when the connection has gone.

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
