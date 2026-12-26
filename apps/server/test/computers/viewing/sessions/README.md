# Viewing tickets and sessions

Check when a live desktop connection must end and how unused tickets expire.

## What it is responsible for

Refuse further tickets at capacity. Permit a new one after unused tickets
expire. Close a desktop at the viewing limit even if the member remains signed in.
Keep the original failure with the caller when reporting a stage duration.
Keep an authorised viewer connected while chat activity continues, including when
a turn starts or a file arrives.

## Main files

- [Session checks](view-sessions.test.ts) advance a simulated clock to each limit
  and verify the exact stop reason.
- [Access during activity](../../../live-view-activity.test.ts) measures when a viewer
  disconnects after a member is removed or a conversation closes.

## How it connects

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
