# Messages about computers

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Protocol](../README.md) › Messages about computers

**Using an assistant's computer**

Check the computer's status → **Request permission to view** → Watch the desktop while access lasts

An assistant can have its own computer, and its owner may want to know whether it is ready
or see what is on its screen. These messages describe the computer, the ticket that opens a
view and the notices that keep it open. They also cover the websites that assistants may
visit.

## What it is responsible for

Define the public details of a computer, the ticket that opens a view and
the notices that keep it open. Server decides who may use each route.

## Main files

- [Website settings](destinations/README.md) check requests and replies for allowed hosts.
- [Inventory](inventory/README.md) describes the list of computers in one organisation.
- [Viewing](viewing/README.md) checks a ticket and the time a picture may remain on screen.

## How it connects

The website checks each notice before updating the display, while the server decides who may
use each route.

[Projections](../../projections/computers/src/computers.ts) supplies the public status fields.
[Computers](../../computers/viewing/README.md) follows changes in access.
[Web](../../../apps/web/state/computers/live-view/README.md) checks each
notice before updating the display.

### Business logic

```mermaid
flowchart TD
  decision{"Is viewing still allowed?"} -->|Yes| yesPath["Keep the picture visible"]
  decision -->|No| noPath["Stop showing it"]
```

- Seeing a computer's status does not include permission to watch its desktop.
- Viewing is checked separately for as long as the picture stays visible.
- An administrator can choose which websites assistants may visit, but that list alone does
  not let an assistant open a connection.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/computers` at the root.
