# Computers

## What this is

Check desktop messages and capture screenshots of assistant computers.
The server uses this library to show the desktop or capture a screenshot.
Taking control of a desktop is still switched off in normal use.

## Where it fits

This shared library works with [the server](../../apps/server/README.md).
The server checks who can see the chat and opens the desktop connection.

```mermaid
flowchart LR
  server["apps/server<br/>back end"] -.->|checks desktop messages| computers["libs/computers<br/>desktop views"]
  computers -.->|checks computer state| auth["libs/auth<br/>computer history"]
  computers -.->|reads and saves control changes| store["libs/event-store<br/>saved events"]
  computers -.->|checks saved data| events["libs/events<br/>event definitions"]
  computers -.->|prepares events| models["libs/models<br/>event preparation"]
```

## What it is responsible for

- Let a viewer see the desktop without sending keyboard or pointer input.
- Capture a complete desktop picture as a PNG file.
- Check which session can send input in tests of temporary desktop control.

## Processes it handles

1. **A person saves a screenshot.** The server checks access and opens a private
   connection. This library reads a complete picture and closes that connection.
   The server scans the picture and checks access again before saving it.

## How to run or test it

Run these commands from the repository root. The tests use the local NATS test server.

```sh
nice -n 10 npm run typecheck -w libs/computers
nice -n 10 npm test -- apps/server/test/writer-lease.test.ts
```

After checking access, pass the authenticated desktop stream to the capture function.

```ts
import { captureDesktop } from '@opencrane/computers';

const picture = await captureDesktop(stream);
```

## Where to read more

- [Implementation](src/README.md) shows where to find each operation.
- [Contracts and tests](README.robot.md) explains the time limits and connection checks.
- [Server routes](../../apps/server/src/computers/README.md) explains who may watch a desktop.
