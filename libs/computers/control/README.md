# Desktop control

Temporary control lets one member operate an assistant’s desktop while the assistant
is stopped. This feature remains switched off in normal use.

## What it is responsible for

Keep the checks that stop work separate from the checks that allow someone to watch
or send input. A stopped executor alone cannot prove the desktop is idle.

## Main files

[Pausing](pausing/README.md) checks the supervisor’s replies and saves the
outcome against the current control request.

## How it connects

[Server](../../../apps/server/src/chat/bridge/README.md) owns the signed connection
to the Computer. [Viewing](../viewing/src/control/README.md) checks the request
and the temporary permission to send input. [Lifecycle](../lifecycle/README.md)
handles idle computers between conversations.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/computers-control-pausing`.
The [package guide](pausing/README.md#how-to-run-or-test-it) covers receipt and deadline tests.
