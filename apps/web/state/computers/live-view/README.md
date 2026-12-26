# Viewing permission and desktop images

A single socket carries the assistant's desktop images and the messages
that tell Web when to stop showing them.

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

[Server](../../../../server/src/computers/README.md) sends permission messages
alongside the images. [Live view](../../../src/app/features/computers/live-view/README.md)
hides the picture when permission expires. The desktop display library
receives only the binary messages.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/computers/live-view/**/*.spec.ts' --include='../state/computers/live-view/*.spec.ts'
```
