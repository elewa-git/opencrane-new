# People requests in Server

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server request and recovery tests](../README.md) › People requests in Server

**Managing people in an organisation**

Owner invites someone → **Person joins and roles change** → Administrator reviews a departure

People join an organisation, take on roles, enter groups and eventually leave. These tests
follow those changes and check the reply a caller receives, the event Server saves and what
other people can read afterwards. A failure could mean that a repeated request saves a
change twice, or that someone sees information after losing access.

## What it is responsible for

Check the response that a caller receives, the event that Server saves and
what other people can read after the change. The tests repeat requests when
a reply is lost and check that access still applies.

## Main files

- [Invitations](invitations/README.md) cover who can invite someone,
  accept an invitation or repeat a request.

- [Member requests](members/README.md) check roles, removal and how Server
  explains a refusal.

- [Departure review](inventory/README.md) checks what a member will lose
  and which records remain.

- [Groups](groups/README.md) cover membership, changes to a group and
  access during a long read.

- [Ownership](ownership/README.md) checks appointments, stepping down and
  changes that arrive in a different order.

- [Wire examples](wire/README.md) keep expected replies independent of the
  code that sends them.

## How it connects

The member routes pass requests to the People library, and shared Server fixtures prepare
the callers and services for each test.

[Member routes](../../src/members/README.md) receive requests for the
[People library](../../../../libs/people/main/README.md). These tests use
the [Server fixtures](../support/README.md) to prepare callers and the
services needed for each request.

## How to run or test it

With the [Server test services](../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/`.
