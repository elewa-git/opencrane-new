# Live member updates

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Messages about people](../README.md) › Live member updates

**Keeping the member list up to date**

Open the member list → **Check live updates and resume requests** → Show changes or reload the list

## What this is

Owners and admins need the member list to stay current, even after a brief loss of
connection. These checks cover the live updates they receive and the request to carry on
from the last change they saw. Each reply also shows which version of the directory it came
from.

## Where it fits

Server accepts the subscription and checks membership and permission before reading changes,
then uses these message formats to reply.

The [Server socket](../../../../apps/server/src/realtime/websocket.ts) accepts a
subscription. [Server](../../../../apps/server/src/realtime/realtime.ts) checks
membership and permission before reading changes from
[Projections](../../../projections/database/src/pg.ts). This [People](../README.md)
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

### Business logic

```mermaid
flowchart TD
  decision{"Has the directory been rebuilt?"} -->|Yes| yesPath["Reload from the start"]
  decision -->|No| noPath["Continue from the last change"]
```

- A subscription must give a valid position from which to start or resume.
- Member details, including the role, are checked before they appear in an update.
- A changed member, a ready notice, a request to start over and a refusal are separate
  replies.
- The ready notice tells the reader that the list has caught up.
- If a repair replaces the directory version, the reader must reload from the start.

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
