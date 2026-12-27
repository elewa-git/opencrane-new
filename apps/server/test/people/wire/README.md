# Membership examples on the wire

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [People requests in Server](../README.md) › Membership examples on the wire

**Checking membership replies**

Server returns a member reply → **Compare with a fixed example** → Client test accepts or fails

Apps that read membership details depend on exact names in each reply. These saved examples
are kept apart from the code that produces the replies, so a test can catch an accidental
change. A mismatch can warn that a client may no longer understand a reply. The examples
leave permission checks to their own libraries.

## What it is responsible for

Use these values when a test needs the exact spelling on the wire.
The real permission checks and validators stay in their own libraries.

## Main files

- [Membership](membership.ts) names member records and replies that a
  caller can see after a change.

## How it connects

Invitation, group and departure tests compare their results with these values.

The [invitation tests](../invitations/README.md) compare refusals, retries
and the first directory reads against these values.
The [group tests](../groups/README.md) read the saved membership.
The [departure checks](../inventory/README.md) verify the result
a reviewer sees when access changes during a request.

<details>
<summary>Technical details</summary>

Keep examples of saved records and HTTP replies independent of the code
that produces them. A change in a reply must still fail a client test.

</details>

## How to run or test it

With the [Server test services](../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/groups/group-ownership-reads.test.ts`.
