# Messages about computers

An owner can check the status of an assistant's computer. Watching its
desktop requires a separate check for as long as the picture stays visible.

## What it is responsible for

Define the public details of a computer, the ticket that opens a view and
the notices that keep it open. Server decides who may use each route.

## Main files

- [Inventory](inventory/README.md) describes the list of computers in one organisation.
- [Viewing](viewing/README.md) checks a ticket and the time a picture may remain on screen.

## How it connects

[Projections](../../projections/main/src/computers.ts) supplies the public status fields.
[Computers](../../computers/viewing/README.md) follows changes in access.
[Web](../../../apps/web/state/computers/live-view/README.md) checks each
notice before updating the display.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/computers` at the root.
