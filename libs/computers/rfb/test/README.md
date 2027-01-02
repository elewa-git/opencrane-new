# Desktop traffic tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Computers](../../README.md) › [Remote Framebuffer](../README.md) › Desktop traffic tests

**Watching an assistant work**

Tests supply recorded desktop messages → **Traffic and capture code processes them** → Tests check the resulting requests and pixels

These tests check that desktop viewing stays read-only and that screenshots are complete.
They use recorded messages and local streams, with no live desktop involved. A failure could
mean that a viewer's keystroke gets through, a split message is misread or an incomplete
picture is accepted.

## What it is responsible for

Exercise split messages, extension notices, forbidden input and complete
or missing pixels without connecting to a live desktop.

## Main files

[traffic.test.ts](traffic.test.ts) supplies independent RFB messages and checks
the resulting requests and PNG pixels.

## How it connects

[Stream checks](../src/rfb.ts) receive recorded bytes. [Capture](../src/capture.ts)
uses a pair of local Node streams. See the [Server tests](../README.robot.md#verification)
for live access checks, storage and scanning.

## How to run or test it

Run `nice -n 10 npx vitest run libs/computers/rfb/test` from the repository root.
