# Viewing tickets and sessions

Check how long a member can keep a desktop open and how unused tickets expire.

## What it is responsible for

Refuse further tickets at capacity. Permit a new one after unused tickets
expire. Close a desktop at the viewing limit even if the member remains signed in.
Keep the original failure with the caller when reporting a stage duration.

## Main files

[Session checks](view-sessions.test.ts) advance a simulated clock to each limit
and verify the exact stop reason.

## How it connects

[Server viewing](../../../../src/computers/viewing/README.md) owns the tickets and
the live session. [Delivery tests](../delivery/README.md) exercise the actual
stream and network delays separately.

## How to run or test it

Run from the repository root. The clock tests need no live desktop.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/viewing/sessions
```
