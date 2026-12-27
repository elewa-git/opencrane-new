# Desktop viewing

## What this is

Check who can view or control an assistant’s desktop and for how long.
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
[Server](../../../apps/server/src/computers/desktop/README.md) confirms the Pod identity
and opens a stream through Kubernetes. Server uses
[Remote Framebuffer](../rfb/README.md) to check desktop messages or receive one
screenshot. The [screenshot route](../../../apps/server/src/computers/screenshots.ts)
checks access again and uses [Files](../../files/README.md) to scan and store
the picture. Internal tests of temporary desktop control use the computer's
saved history in NATS JetStream. The [chat bridge](../../../apps/server/src/chat/bridge/bridge-control.ts)
passes the supervisor's reply to Viewing. Viewing checks it against that
computer and the work the member asked to stop.

```mermaid
flowchart LR
  server["apps/server<br/>authorised desktop connections"] -.->|check access| viewing["libs/computers/viewing<br/>desktop access and control"]
  server -.->|check messages| rfb["Remote Framebuffer<br/>desktop pictures"]
  viewing -.-> access["Auth, Conversations and People<br/>computer and membership checks"]
  viewing -.-> protocol["Protocol<br/>viewing permission and time limit"]
  server -->|opens a stream| pod["Kubernetes<br/>assistant computer"]
  viewing -.-> store["libs/event-store<br/>control history"]
  store -->|reads and saves changes| log["NATS JetStream<br/>event history"]
```

## What it is responsible for

- Check the member’s access, conversation status and current computer on each renewal.
- Give Server the saved Pod UID so it can reject a replacement computer.
- Pause delivery if membership cannot be confirmed in time. Stop it on refusal.
- Tell Server when viewing permission expires and which check was unavailable.
- Recheck access before Server publishes a screenshot.
- Recognise a repeated request or refusal without pausing the computer twice.
- Limit temporary control to one authorised session when testing that feature.

## Processes it handles

**A member opens a live view.** Viewing checks access before Server opens the
connection. Viewing keeps checking that the same member may watch
the same computer while the connection remains open.

**A permission check takes too long.** Viewing pauses delivery if the last
permission expires. [Server](../../../apps/server/src/computers/viewing/view-timing.ts)
logs the delay without recording desktop contents. An explicit refusal ends the view.

**A member saves a screenshot.** Server asks Viewing to check access before
opening a separate connection. If the member loses access during capture,
the second check stops Server from publishing the file.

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

For a session that starts at 500 ms and has permission until 2,000 ms
on the same clock, report the expiry relative to the start.

```ts
import { relativeLeaseExpiry } from '@opencrane/computers-viewing/lease';

const notice = relativeLeaseExpiry(2_000, 500);
```

## Where to read more

- [The domain map](../../../docs/architecture/areas.md#computers) places viewing alongside computer lifecycle.
- [Viewing code](src/README.md) maps access checks and renewals.
- [Remote Framebuffer](../rfb/README.md) explains desktop traffic and screenshots.
- [Desktop contracts](README.robot.md) explain time limits and temporary control.
- [Server routes](../../../apps/server/src/computers/README.md) describe who can watch or save a picture.
