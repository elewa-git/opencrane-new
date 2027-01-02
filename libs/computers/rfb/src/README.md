# Remote Framebuffer implementation

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Computers](../../README.md) › [Remote Framebuffer](../README.md) › Remote Framebuffer implementation

**Watching an assistant work**

Server supplies an approved connection → **Messages or pixels are checked** → Server receives checked messages or a PNG

Someone watching a desktop should see it without being able to disturb the work. This code
inspects traffic on a connection that Server has already opened. It can also turn one
complete desktop picture into a PNG image.

## What it is responsible for

Keep live viewers read-only and require a complete picture before encoding
a screenshot. Server chooses the computer and checks the member’s access.

## Main files

- [rfb.ts](rfb.ts) checks both directions of a live desktop connection.
- [stream.types.ts](stream.types.ts) describes the checks a writer supplies for each message.
- [wire.ts](wire.ts) gives live and captured pictures the same wire format and size limits.
- [capture.ts](capture.ts) reads one complete update and encodes its pixels as a PNG.

## How it connects

[Server](../../../../apps/server/src/computers/README.md) supplies an authorised
stream or callbacks for complete messages. Capture uses Node compression
and checksum functions. The package never opens a connection itself.

### Business logic

```mermaid
flowchart TD
  decision{"Has every pixel arrived?"} -->|Yes| yesPath["Create the PNG"]
  decision -->|No| noPath["Return no screenshot"]
```

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/computers-rfb` from the root.
The [test guide](../README.md#how-to-run-or-test-it) covers traffic and screenshots.
