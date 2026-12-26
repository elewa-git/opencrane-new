# Member feed checks

Describe the messages used to start and follow a directory subscription.

## What it is responsible for

Check the subscription position, require a generation on every reply and
allow member details only in a member update.

## Main files

[`realtime.ts`](realtime.ts) checks the request, member details and four reply formats.
[`realtime.types.ts`](realtime.types.ts) derives the reply type from the same check.
[`member-feed.ts`](member-feed.ts) names the version, topic and messages.

## How it connects

[Projections](../../../../projections/main/src/pg.ts) checks a member row before
[Server](../../../../../apps/server/src/realtime/realtime.ts) sends it. These Zod checks
use the [member role](../../../../events/people/membership/README.md) from the
recorded membership. They run without a database connection or socket.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-people-updates` at the root.
