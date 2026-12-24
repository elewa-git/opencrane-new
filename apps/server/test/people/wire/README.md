# Membership examples on the wire

Keep examples of saved records and HTTP replies independent of the code
that produces them. A change in a reply must still fail a client test.

## What it is responsible for

Use these values when a test needs the exact spelling on the wire.
The real permission checks and validators stay in their own libraries.

## Main files

- [Membership](membership.ts) names member records and replies that a
  caller can see after a change.

## How it connects

The [invitation tests](../invitations/README.md) compare refusals, retries
and the first directory reads against these values.
The [group tests](../groups/README.md) read the saved membership.
The [departure checks](../inventory/README.md) verify the result
a reviewer sees when access changes during a request.

## How to run or test it

With the [Server test services](../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/groups/group-ownership-reads.test.ts`.
