# Viewing permission and desktop images

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Computer state](../README.md) › Viewing permission and desktop images

**Watching an assistant's desktop**

Open the viewing dialog → **Check permission and receive images** → Clear the picture on leaving

Watching an assistant at work needs a steady flow of pictures and regular confirmation that
the viewer is still allowed to see them. Both arrive over one connection. This part
separates them and hides the picture when a confirmation is late.

## What it is responsible for

Ask Server for permission when someone opens the dialog. Check the reply
before loading the viewer. Close the socket and remove the picture when
the person leaves or switches conversations. Hide the picture if the next
permission message is late.

Pass image bytes only to the current display. Keep the connection handshake
so the display can restart after a pause without showing old images.

## Main files

[The store](live-view.store.ts) owns the viewing request, socket, timer and
[connection state](live-view.types.ts). The dialog reads its signals and
passes along actions such as retrying and changing the scale.

[The lease channel](lease-channel.ts) checks the
[permission messages](../../../../../libs/protocol/computers/viewing/README.md) and
translates each deadline to the browser's clock. [Its tests](lease-channel.spec.ts)
cover expiry limits, invalid messages and detached displays.

## How it connects

The viewing dialog reads the current state from here and passes back actions such as
retrying or changing the scale.

[Server](../../../../server/src/computers/README.md) sends permission messages
alongside the images. [Live view](../../../src/app/features/computers/live-view/README.md)
hides the picture when permission expires. The desktop display library
receives only the binary messages.

### Business logic

- The permission reply is checked before the viewer loads.
- Leaving or switching conversations closes the connection and removes the picture.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/computers/live-view/**/*.spec.ts' --include='../state/computers/live-view/*.spec.ts'
```
