# Live member updates

## What this is

Check live member updates and requests to resume the directory feed.
An owner or admin can reconnect after a short interruption and ask for
changes since the last one they saw.

## Where it fits

The [Server socket](../../../../apps/server/src/realtime/websocket.ts) accepts a
subscription. [Server](../../../../apps/server/src/realtime/realtime.ts) checks
membership and permission before reading changes from
[Projections](../../../projections/main/src/pg.ts). This [People](../README.md)
package checks the messages in memory. Server owns the live connection.

```mermaid
flowchart LR
  admin["Owner or admin"] -->|subscribes| server["Server<br/>access check"]
  server -->|reads member changes| views["Projections<br/>PostgreSQL"]
  views -.-> checks["Protocol<br/>member updates"]
  server -.-> checks
  menu["Web<br/>organisation menu"] -.-> checks
  checks -.-> membership["Membership events<br/>member roles"]
```

## What it is responsible for

- Check the position where the reader wants to start or resume.
- Check a member's details against the [roles](../../../events/people/membership/README.md)
  before they appear in an update.
- Distinguish a changed member from readiness, a request to start over or a refusal.
- Keep each reply tied to the version of the directory that produced it.

## Processes it handles

After a first subscription, the reader receives available changes and a
notice when the list has caught up. A number in each reply identifies
which rebuild of the directory it belongs to. If a repair replaces that
version, Server asks the reader to reload from the start.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-people-updates
nice -n 10 npx vitest run libs/protocol/people/updates/test libs/protocol/connection/socket/test/messages.test.ts
```

Start with the first available change.

```ts
import { subscribeSchema } from '@opencrane/protocol-people-updates';
import { MemberFeed } from '@opencrane/protocol-people-updates/values';

const first = { type: MemberFeed.Subscribe, topic: MemberFeed.Topic, since: 0 };
const request = subscribeSchema.parse(first);
```

## Where to read more

- [Message fields](README.robot.md) describes the version, position and generation.
- [Checks](src/README.md) and [examples](test/README.md) explain malformed messages.
- [Protocol](../../README.md) lists the other browser and Server contracts.
