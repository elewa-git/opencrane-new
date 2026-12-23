# Computers

## What this is

Check computer activity and handle assistant desktop views.
A background worker uses activity to decide when an assistant's computer can pause.
The server uses this library to show the desktop or capture a screenshot.
Taking control of a desktop is still switched off in normal use.

## Where it fits

This shared library works with [the server](../../apps/server/README.md)
and [background workers](../../apps/ops/README.md).
The server checks who can see the chat and opens the desktop connection.
The worker manages the computer through [Isolation](../isolation/README.md).

```mermaid
flowchart LR
  ops["apps/ops<br/>background workers"] -.->|checks idle time| computers["libs/computers<br/>activity and desktop views"]
  server["apps/server<br/>back end"] -.->|checks desktop messages| computers
  computers -.->|checks computer state| auth["libs/auth<br/>computer history"]
  computers -.->|reads and saves control changes| store["libs/event-store<br/>saved events"]
  computers -.->|checks saved data| events["libs/events<br/>event definitions"]
  computers -.->|identifies assistants| models["libs/models<br/>assistant identities"]
```

## What it is responsible for

- Keep a computer awake while a reply is pending or a new member is getting started.
- Let a viewer see the desktop without sending keyboard or pointer input.
- Capture a complete desktop picture as a PNG file.
- Check which session can send input in tests of temporary desktop control.

## Processes it handles

1. **A computer goes quiet.** A worker records chat activity and asks whether the
   computer is idle. It waits for open turns to finish before pausing the computer.
2. **A person saves a screenshot.** The server checks access and opens a private
   connection. This library reads a complete picture and closes that connection.
   The server scans the picture and checks access again before saving it.

## How to run or test it

Run these commands from the repository root. The tests use the local NATS test server.

```sh
nice -n 10 npm run typecheck -w libs/computers
nice -n 10 npm test -- apps/ops/test/idle.test.ts apps/server/test/writer-lease.test.ts
```

A worker supplies the events it has read in order and the time the computer became ready.

```ts
import { computerActivity } from '@opencrane/computers';

const activity = computerActivity();
for (const event of events) activity.record(event);
const idle = activity.isIdle(assistantId, readyAt, Date.now(), idleMs);
```

## Where to read more

- [Implementation](src/README.md) shows where to find each operation.
- [Contracts and tests](README.robot.md) explains the time limits and connection checks.
- [Server routes](../../apps/server/src/computers/README.md) explains who may watch a desktop.
