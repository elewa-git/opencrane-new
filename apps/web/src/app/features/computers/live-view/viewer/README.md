# Displaying a computer screen

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Computers](../../README.md) › [Live view](../README.md) › Displaying a computer screen

**Watching an assistant work**

Request the live view → **Load the screen viewer** → Receive desktop pictures

Someone watching an assistant's desktop in a web page needs a viewer that can display a
remote screen. OpenCrane uses a browser library called noVNC for this. The website can scale
the picture or disconnect, and development and production versions use the same viewer.

## What it is responsible for

Supply the same viewer constructor to the development and production
builds. The viewing store decides whether a picture may be shown.

## Main files

The [loader](novnc-constructor.ts) selects the constructor. The
[interface](novnc.d.ts) describes the channel, scaling and disconnect controls
the website uses.

## How it connects

The live view dialog loads this viewer when someone asks to watch, and the viewing store
passes it pictures after checking access.

The [dialog](../live-view.component.ts) loads the viewer when requested.
The [viewing store](../../../../../../state/computers/live-view/README.md)
checks access and handles the incoming pictures.

### Business logic

- Loading the viewer does not give someone access. A separate check decides whether each
  picture may be shown.

## How to run or test it

Run the [live view checks](../README.md#how-to-run-or-test-it).
The [pause tests](novnc-pause.spec.ts) connect the real noVNC client
to the local test channel.
