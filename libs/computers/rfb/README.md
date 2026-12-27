# Remote Framebuffer

## What this is

Check live desktop messages and turn a complete screenshot into a PNG.
Remote Framebuffer (RFB) carries pictures from an assistant’s computer and
display requests from the browser. Members can watch a desktop without
being able to type or click.

## Where it fits

The [Server desktop route](../../../apps/server/src/computers/view.ts) asks
[Viewing](../viewing/README.md) to check who may watch. Server confirms the
Pod identity and opens the desktop connection. This part of
[Computers](../README.md) checks the bytes on that connection.

The [screenshot route](../../../apps/server/src/computers/screenshots.ts)
uses a separate connection. Server checks access again before publishing
the image with [Files](../../files/README.md).

```mermaid
flowchart LR
  browser["Browser"] -->|display requests| server["Server"]
  server -.->|check access| viewing["Viewing"]
  server -.->|check messages or capture a picture| rfb["Remote Framebuffer"]
  server -->|desktop connection| computer["Assistant computer"]
  server -.->|scan and store a screenshot| files["Files"]
```

## What it is responsible for

- Wait for a complete RFB message even when it arrives across several packets.
- Let a read-only viewer request pictures and refuse keyboard, pointer and clipboard input.
- Check the writer’s permission for each message in tests of temporary control.
- Return a PNG only when the computer has supplied every pixel.

## Processes it handles

**A member watches a desktop.** Server passes each block of bytes to the
[stream checks](src/rfb.ts). A keyboard message ends the read-only session
even when its bytes arrive in separate packets.

**A member saves a picture.** [Capture](src/capture.ts) asks for one picture
and closes the connection when it finishes or fails. Server handles file
scanning, storage and publication.

## How to run or test it

Run from the repository root. The [traffic tests](test/README.md) use only
local streams. The writer tests use the local NATS binary.
The screenshot tests also need Docker and a disposable PostgreSQL server in
`PG_TEST_URL`.

```sh
nice -n 10 npm run typecheck -w @opencrane/computers-rfb
nice -n 10 npx vitest run libs/computers/rfb/test
nice -n 10 npx vitest run apps/server/test/computers/control/writer-lease.test.ts
nice -n 10 npx vitest run apps/server/test/computers/desktop/screenshots.test.ts
```

Given an authenticated desktop connection, request one picture.

```ts
import { captureDesktop } from '@opencrane/computers-rfb/capture';

const { bytes, width, height } = await captureDesktop(desktop);
```

## Where to read more

- [Message and image limits](README.robot.md) describes each direction of traffic.
- [Server desktop connections](../../../apps/server/src/computers/desktop/README.md) explains how Server finds the correct Pod.
- [Viewing permissions](../viewing/README.robot.md) describes access checks and expiry.
