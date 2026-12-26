# Desktop viewing

The server can show a desktop or ask for one picture.

## What it is responsible for

Check current membership, chat access and the saved computer before showing
a desktop. Check desktop messages and return only complete pictures for screenshots.

## Main files

- [view-access.ts](view-access.ts) checks the conversation and the latest computer claim.
- [takeover-desktop-access.ts](takeover-desktop-access.ts) checks direct and group grants.
- [view-lease.ts](view-lease.ts) pauses delivery when the last access check expires
  and reports when it expired.
- [view-timing.ts](view-timing.ts) reports elapsed time for access checks and Pod lookups.
- [options.ts](options.ts) separates the access deadline from the member lookup
  and the function that opens the desktop stream.
- [capture.ts](capture.ts) reads a single frame and returns a PNG.
- [rfb.ts](rfb.ts) checks messages in both directions and keeps viewers read-only.
- [Control](control/README.md) checks which session, if any, can send input.

## How it connects

[Server](../../../../apps/server/src/computers/README.md) supplies the
signed-in member. It [checks the Pod](../../../../apps/server/src/computers/desktop/desktop.ts)
and opens a stream through Kubernetes when the access check succeeds.

## How to run or test it

Run from the repository root with the [test services](../README.robot.md#tests).

```sh
nice -n 10 npx vitest run apps/server/test/computers/desktop/screenshots.test.ts
```
