# Desktop viewing checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about computers](../../README.md) › [Desktop viewing messages](../README.md) › Desktop viewing checks

**Watching an assistant's desktop**

Receive a viewing ticket → **Check the time limit** → Update the desktop picture

A viewing ticket lets the browser connect to an assistant's desktop. Short periods of
permission then decide how long the picture may stay on screen. This guide covers the checks
on that first reply and on each later notice.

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

Computers checks access before a notice is sent, and Web validates the notice before
changing the display.

[Computers](../../../../computers/viewing/src/view-lease.ts) checks access
before sending a notice. Web validates it before updating the display.

### Business logic

```mermaid
flowchart TD
  decision{"Is the viewing period within the maximum?"} -->|Yes| yesPath["Allow that length of time"]
  decision -->|No| noPath["Refuse the notice"]
```

- A notice either pauses the view or carries a deadline.
- Any period longer than Server's maximum is refused.
- Close codes let Web explain why viewing stopped.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
