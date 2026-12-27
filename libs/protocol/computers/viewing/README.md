# Desktop viewing messages

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Messages about computers](../README.md) › Desktop viewing messages

**Watching an assistant's desktop**

Request a viewing ticket → **Check viewing permission** → Show or hide the picture

## What this is

Someone watching an assistant's desktop should see it only while they have permission. The
connection can stay open after that permission ends, so the browser needs a clear time limit
for the picture. These messages carry the ticket, the time limit and the reason viewing
stopped.

## Where it fits

Server sends permission notices after Computers checks access, and Web uses them to pause,
resume or hide the picture.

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

### Business logic

```mermaid
flowchart TD
  decision{"Does a valid notice allow viewing?"} -->|Yes| yesPath["Show the picture until its deadline"]
  decision -->|No| noPath["Do not extend the viewing time"]
```

- Web needs both a ticket and a viewing session before it opens the connection.
- A notice that allows viewing carries two times from Server's clock, which tell Web how
  long the picture may stay visible.
- A period longer than Server's maximum is refused.
- When Server closes the connection, Web can tell whether access changed or could not be
  checked.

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
