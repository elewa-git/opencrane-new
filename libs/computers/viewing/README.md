# Desktop viewing

## What this is

Show a live desktop or capture a screenshot for an authorised viewer.
A member can watch an assistant work without sending keystrokes or moving
the pointer. They can also save a picture of the desktop in the chat.
Taking control of the desktop remains switched off in normal use.

## Where it fits

This part of [Computers](../README.md) runs inside Server. The
[live view route](../../../apps/server/src/computers/view.ts) asks Viewing to
check the member’s chat access and find the current computer. The
[viewing lease](src/view-lease.ts) limits how long that permission lasts.
The [browser contract](../../protocol/computers/viewing/src/lease-values.ts) sets the time
limit used by both the viewing service and the desktop display.
Viewing confirms the Pod identity and opens a stream through Kubernetes. Server uses the
[main package](../main/README.md) to pass desktop messages to Viewing.
A screenshot uses a separate connection that closes when capture ends.

Viewing assembles pictures in memory. The [screenshot route](../../../apps/server/src/computers/screenshots.ts)
checks access again and uses [Files](../../files/README.md) to scan and store
the picture. Internal tests of temporary desktop control use the computer's
saved history in NATS JetStream. The [chat bridge](../../../apps/server/src/chat/bridge/bridge-control.ts)
passes the supervisor's reply to Viewing. Viewing checks it against that
computer and the work the member asked to stop.

```mermaid
flowchart LR
  server["apps/server<br/>authorised desktop connections"] -.-> main["libs/computers/main<br/>public computer operations"]
  main -.-> viewing["libs/computers/viewing<br/>desktop messages and pictures"]
  server -.->|checks access, expiry and pause receipts| viewing
  viewing -.-> access["Auth, Conversations and People<br/>computer and membership checks"]
  viewing -.-> protocol["Protocol<br/>viewing permission and time limit"]
  viewing -->|opens a stream| pod["Kubernetes<br/>assistant computer"]
  viewing -.-> store["libs/event-store<br/>control history"]
  store -->|reads and saves changes| log["NATS JetStream<br/>event history"]
```

## What it is responsible for

- Check the member’s access, conversation status and current computer on each renewal.
- Connect to the computer identified by its saved Pod UID.
- Pause delivery if membership cannot be confirmed in time. Stop it on refusal.
- Tell Server when viewing permission expires and which check was unavailable.
- Check each complete desktop message before forwarding it.
- Prevent a read-only viewer from sending keyboard or pointer input.
- Return one complete screenshot as a PNG image and close the connection.
- Recognise a repeated request or refusal without pausing the computer twice.
- Limit temporary control to one authorised session when testing that feature.

## Processes it handles

**A member opens a live view.** Viewing checks access before opening the
connection. It joins partial messages and forwards display requests.
A keyboard message is refused even if it arrives in several pieces.

**A permission check takes too long.** Viewing pauses delivery if the last
permission expires. [Server](../../../apps/server/src/computers/viewing/view-timing.ts)
logs the delay without recording desktop contents. An explicit refusal ends the view.

**A member saves a screenshot.** Viewing requests one picture and returns
its bytes and dimensions. An incomplete or oversized picture fails the
capture. If the member has lost access, Server refuses to publish the file.

**A test session asks to pause the computer.** Viewing records when the
running work stops. Before confirming a pause, it checks a second reply
from the same supervisor to make sure the desktop is idle too. Reconnecting
cannot give the same request more time on the running server.

**A test session returns control.** Viewing records the return in the
computer's history. Repeating the return cannot extend the session or
restore permission to send input.

## How to run or test it

Run from the repository root with the [test NATS binary](../../../scripts/fetch-nats.sh).
The [pause tests](../../../apps/server/test/conversations/bridge/bridge-pausing.test.ts) cover
mismatched replies and the [deadline tests](../../../apps/server/test/conversations/bridge/access/bridge-deadline.test.ts)
check that a change to the system clock cannot extend a running request.
The [writer tests](../../../apps/server/test/computers/control/writer-lease.test.ts) cover input
checks and expiry. The [timing tests](../../../apps/server/test/computers/viewing/delivery/live-view-timings.test.ts)
and [screenshot tests](../../../apps/server/test/computers/desktop/screenshots.test.ts) also need
Docker and a disposable PostgreSQL server in `PG_TEST_URL`.

```sh
nice -n 10 npm run typecheck -w @opencrane/computers-viewing
nice -n 10 npx vitest run apps/server/test/conversations/bridge/bridge-pausing.test.ts apps/server/test/conversations/bridge/access/bridge-deadline.test.ts
nice -n 10 npx vitest run apps/server/test/computers/viewing/delivery/live-view-timings.test.ts
nice -n 10 npx vitest run apps/server/test/computers/control/writer-lease.test.ts apps/server/test/computers/desktop/screenshots.test.ts
```

Given an authenticated desktop connection, read one picture. The caller
still has to check the file before publishing it.

```ts
import { captureDesktop } from '@opencrane/computers-viewing';

const { bytes, width, height } = await captureDesktop(desktop);
```

## Where to read more

- [The domain map](../../../docs/architecture/areas.md#computers) places viewing alongside computer lifecycle.
- [Viewer and capture code](src/README.md) maps the two ways to read the desktop.
- [Desktop contracts](README.robot.md) explain time limits and temporary control.
- [Server routes](../../../apps/server/src/computers/README.md) describe who can watch or save a picture.
