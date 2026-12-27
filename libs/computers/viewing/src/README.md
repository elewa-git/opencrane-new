# Desktop viewing

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Computers](../../README.md) › [Desktop viewing](../README.md) › Source

**Watching an assistant work**

Server supplies the signed-in member → **Chat access and computer are checked** → Desktop stream opens

A desktop may show private work, so each viewer needs a current right to see it. This code
checks membership, chat access and the saved computer before anything is shown. It also
reports when permission expires and how long checks take.

## What it is responsible for

Check current membership, chat access and the saved computer before showing
a desktop. Recheck access before Server publishes a screenshot.

## Main files

- [models](models/README.md) describes the saved events kept about each computer.
- [view-access.ts](view-access.ts) checks the conversation and the viewer's membership.
- [viewed-computer.infra.ts](viewed-computer.infra.ts) checks that the computer is ready and matches its
  latest claim.
- [view-lease.ts](view-lease.ts) pauses delivery when the last access check expires
  and reports when it expired.
- [view-timing.ts](view-timing.ts) reports elapsed time for access checks and Pod lookups.
- [options.ts](options.ts) separates the access deadline from the member lookup
  and the function that opens the desktop stream.

## How it connects

[Server](../../../../apps/server/src/computers/README.md) supplies the
signed-in member. It [checks the Pod](../../../../apps/server/src/computers/desktop/desktop.ts)
and opens a stream through Kubernetes when the access check succeeds.
[Remote Framebuffer](../../rfb/README.md) checks traffic on that stream.
[Control](../../control/main/README.md) reuses the access check before a control request.

## How to run or test it

Run from the repository root with the [test services](../README.robot.md#tests).

```sh
nice -n 10 npx vitest run apps/server/test/computers/desktop/screenshots.test.ts
```
