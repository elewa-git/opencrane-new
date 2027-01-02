# Member feed checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about people](../../README.md) › [Live member updates](../README.md) › Member feed checks

**Keeping the member list up to date**

Ask to follow the directory → **Check each feed message** → Update the list on screen

Someone following the member list needs to know whether a message brings a change, says the
list is ready, asks them to start again or refuses the request. These checks cover the
subscription request and those four replies. They also check member details before they are
sent.

## What it is responsible for

Check the subscription position, require a generation on every reply and
allow member details only in a member update.

## Main files

[`realtime.ts`](realtime.ts) checks the request, member details and four reply formats.
[`realtime.types.ts`](realtime.types.ts) derives the reply type from the same check.
[`member-feed.ts`](member-feed.ts) names the version, topic and messages.

## How it connects

Projections checks each member row with these rules before Server sends it to the reader.

[Projections](../../../../projections/database/src/pg.ts) checks a member row before
[Server](../../../../../apps/server/src/realtime/realtime.ts) sends it. These Zod checks
use the [member role](../../../../events/people/membership/README.md) from the
recorded membership. They run without a database connection or socket.

### Business logic

```mermaid
flowchart TD
  decision{"Is this a member update?"} -->|Yes| yesPath["Allow checked member details"]
  decision -->|No| noPath["Reject any member details"]
```

- Every reply must identify the directory version that produced it.
- Only a member update may carry member details.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-people-updates` at the root.
