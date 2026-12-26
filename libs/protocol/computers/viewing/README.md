# Desktop viewing messages

## What this is

Check the ticket and time limit for viewing an assistant’s desktop.
Web needs to hide the picture when permission expires, even if the desktop
connection stays open.

## Where it fits

[Computers](../../../computers/viewing/README.md) checks access inside
Server. The [Web store](../../../../apps/web/state/computers/live-view/README.md)
opens the viewing socket. Both import this [Protocol](../../README.md)
package to agree on how long permission can last. It runs in memory and
opens no connections.

```mermaid
flowchart LR
  server["Server<br/>viewing route"] -.-> checks["Computers<br/>access checks"]
  checks -.-> shared["Protocol<br/>tickets and time limits"]
  server -->|sends permission notices| web["Web<br/>desktop display"]
  web -.-> shared
```

## What it is responsible for

- Require both a ticket and a viewing session before Web opens the socket.
- Share the [notice values](src/lease-values.ts) that pause and resume the picture.
- Tell Web whether access changed or Server could not check access when it closed the socket.
- Check each time limit against the [maximum](src/lease-values.ts) Server uses.

## Processes it handles

The viewer checks the first reply before connecting. A permission notice
then carries two times from Server's clock. Together they tell Web how
long it can keep the picture visible. A malformed notice cannot extend
the previous deadline.

## How to run or test it

Run the [examples](test/live-view.test.ts) from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-computers-viewing
nice -n 10 npx vitest run libs/protocol/computers/viewing/test
```

This notice lets the viewer show the picture for at most one second.

```ts
import { viewLeaseNoticeSchema } from '@opencrane/protocol-computers-viewing';

const notice = viewLeaseNoticeSchema.parse({ lease: 'valid', at: 100, until: 1100 });
```

## Where to read more

- [Ticket and timing rules](README.robot.md) lists each field and its limits.
- [Implementation](src/README.md) covers the types the viewer can use.
- [Messages about computers](../README.md) describes the service and browser roles.
