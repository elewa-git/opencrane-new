# Viewing tickets and sessions

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Computer access](../../README.md) › [Viewing permissions](../README.md) › Viewing tickets and sessions

**Watching a Computer at work**

Issue a viewing ticket → **Track the live session** → Close at the limit

A viewer needs a ticket to join, and each live session has a time limit. These tests fill
the available places, let unused tickets expire and check that viewing stops on time even if
the member remains signed in. They also confirm that a new turn or an arriving file leaves
an authorised viewer connected. A failure could mean blocked places, an overlong session or
a needless disconnection.

## What it is responsible for

Refuse further tickets at capacity. Permit a new one after unused tickets
expire. Close a desktop at the viewing limit even if the member remains signed in.
Keep the original failure with the caller when reporting a stage duration.
Keep an authorised viewer connected while chat activity continues, including when
a turn starts or a file arrives.

## Main files

- [Session checks](view-sessions.test.ts) advance a simulated clock to each limit
  and verify the exact stop reason.
- [Access during activity](live-view-activity.test.ts) measures when a viewer
  disconnects after a member is removed or a conversation closes.

## How it connects

Server viewing owns the tickets and sessions, while separate delivery tests cover the
picture stream and network delays.

[Server viewing](../../../../src/computers/viewing/README.md) owns the tickets and
the live session. [Delivery tests](../delivery/README.md) exercise the actual
stream and network delays separately.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.
The clock tests need no live desktop. Activity checks open a local viewing socket
and need the test databases.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/viewing/sessions
```
