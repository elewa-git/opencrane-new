# Computers

This feature lets people see what is happening on an assistant's computer
from the conversation that owns the session.

## What it is responsible for

Show when the desktop is available, when access is being checked and when
the picture must be hidden. Keep the display read-only.

## Main files

[Capture status](capture-status.component.ts) keeps keyboard focus on a
screenshot request while the member checks the result or tries again.

[Live view](live-view/README.md) opens the desktop in a dialog, scales the
picture and lets the person ask chat to save a screenshot.

## How it connects

[Chat](../conversations/workspace/README.md) supplies the conversation.
[Computer state](../../../../state/computers/README.md) follows the permission
notices that Server sends alongside the desktop images.

## How to run or test it

Run the [Live view checks](live-view/README.md#how-to-run-or-test-it) from
the repository root.
