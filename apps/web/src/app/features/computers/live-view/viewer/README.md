# Displaying a computer screen

The live view opens a read-only desktop through noVNC, a browser library
that displays remote screens.

## What it is responsible for

Supply the same viewer constructor to the development and production
builds. The viewing store decides whether a picture may be shown.

## Main files

The [loader](novnc-constructor.ts) selects the constructor. The
[interface](novnc.d.ts) describes the channel, scaling and disconnect controls
the website uses.

## How it connects

The [dialog](../live-view.component.ts) loads the viewer when requested.
The [viewing store](../../../../../../state/computers/live-view/README.md)
checks access and handles the incoming pictures.

## How to run or test it

Run the [live view checks](../README.md#how-to-run-or-test-it).
The [pause tests](novnc-pause.spec.ts) connect the real noVNC client
to the local test channel.
