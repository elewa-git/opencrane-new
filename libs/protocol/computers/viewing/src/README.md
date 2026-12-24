# Desktop viewing checks

Web uses a ticket to connect and short periods of permission to keep
displaying images.

## What it is responsible for

Check the admission reply and the two forms of permission notice.
Refuse any period longer than the maximum Server can grant.

## Main files

[Viewing checks](live-view.ts) validate the fields against the
[notice values and time limit](lease-values.ts) used by Server. The same file
names the close codes Web uses to explain why viewing stopped.
[Reply types](live-view.types.ts) distinguish a paused view from a notice
that carries a deadline.

## How it connects

[Computers](../../../../computers/viewing/src/view-lease.ts) checks access
before sending a notice. Web validates it before updating the display.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
