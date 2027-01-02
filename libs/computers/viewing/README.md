# Desktop viewing

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Computers](../README.md) › Desktop viewing

**Watching an assistant work**

Member opens a desktop view → **Viewing checks their access** → Server streams the desktop while checks continue

## What this is

Members can watch an assistant's desktop as it works, or save a picture of it in the chat.
Viewing decides who may do this and keeps checking while the view is open. Taking control of
the desktop remains switched off in normal use.

## Where it fits

```mermaid
flowchart LR
  server["apps/server<br/>authorised desktop connections"] -.->|check access| viewing["libs/computers/viewing<br/>desktop access checks"]
  server -.->|check messages| rfb["Remote Framebuffer<br/>desktop pictures"]
  viewing -.-> access["Auth, Conversations and People<br/>computer and membership checks"]
  viewing -.-> protocol["Protocol<br/>viewing permission and time limit"]
  server -->|opens a stream| pod["Kubernetes<br/>assistant computer"]
  viewing -.-> store["libs/event-store<br/>Computer history"]
  store -->|reads saved changes| log["NATS JetStream<br/>event history"]
```

### Business logic

- Server can reject a replacement computer because Viewing supplies the identity of the
  saved one.
- Access is checked again after a screenshot is captured, and losing access stops
  publication.

<details>
<summary>Technical details</summary>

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
the picture. [Control](../control/main/README.md) uses the same viewing check
before it accepts a request to operate the desktop.

</details>

## What it is responsible for

- Check the member’s access, conversation status and current computer on each renewal.
- Give Server the saved Pod UID so it can reject a replacement computer.
- Pause delivery if membership cannot be confirmed in time. Stop it on refusal.
- Tell Server when viewing permission expires and which check was unavailable.
- Recheck access before Server publishes a screenshot.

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

## How to run or test it

Run from the repository root with the [test NATS binary](../../../scripts/fetch-nats.sh).
The [timing tests](../../../apps/server/test/computers/viewing/delivery/live-view-timings.test.ts)
and [screenshot tests](../../../apps/server/test/computers/desktop/screenshots.test.ts) also need
Docker and a disposable PostgreSQL server in `PG_TEST_URL`.

```sh
nice -n 10 npm run typecheck -w @opencrane/computers-viewing
nice -n 10 npx vitest run apps/server/test/computers/viewing/delivery/live-view-timings.test.ts
nice -n 10 npx vitest run apps/server/test/computers/desktop/screenshots.test.ts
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
- [Desktop contracts](README.robot.md) explain permission checks and time limits.
- [Server routes](../../../apps/server/src/computers/README.md) describe who can watch or save a picture.
