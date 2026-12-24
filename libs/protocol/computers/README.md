# Messages about computers

A member who watches an assistant work needs a current permission check
for as long as the desktop stays visible.

## What it is responsible for

Keep the fields that Web and Server use to start and renew a view together.
The server decides who may watch.

## Main files

[Viewing](viewing/README.md) checks the ticket, the viewing session and
the time for which a picture may remain on screen.

## How it connects

[Computers](../../computers/viewing/README.md) follows changes in access.
[Web](../../../apps/web/state/computers/live-view/README.md) checks each
notice before updating the display.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/computers/viewing/test` at the root.
