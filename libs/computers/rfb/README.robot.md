# Remote Framebuffer contract

Server opens the authenticated stream. The package uses only Node APIs. It
has no credentials, network address, event writer or access to saved history.

[Wire values](src/wire.ts) keep live and captured pictures on the same
version of RFB. Each request for raw pixels gets a fresh buffer so a change
by one caller cannot affect another session.

## Live connections

Import `viewerStream` and `desktopStream` from `@opencrane/computers-rfb/streams`.
The [desktop route](../../../apps/server/src/computers/view.ts) supplies the
forward and refusal functions. A refusal clears pending bytes and stops
further delivery in that direction.

[Client messages](src/rfb.ts) use RFB 3.8, a shared session and raw pixels.
Limit buffered input to 8,192 bytes and encoding lists to 256 entries.
Keyboard and pointer messages require `writerStream` and a current writer
slot. Check the slot before forwarding each complete message. Server keeps
temporary control switched off in normal use.

Limit buffered desktop traffic to 4 MiB. Accept only raw rectangles inside
the display. Discard bell messages and the two supported Kasm notices.
Refuse clipboard messages and unsupported extensions.

## Screenshots

Import [`captureDesktop`](src/capture.ts) from `@opencrane/computers-rfb/capture`.
Give it an authenticated stream reserved for one capture. It destroys the
stream on success or failure. The ten-second deadline includes setup.
Limit each axis to 4,096 pixels and raw pixels to 4 MiB. Require between
one and 1,024 rectangles covering every pixel. Return PNG bytes, width,
height and capture time. The [route](../../../apps/server/src/computers/screenshots.ts)
handles the file limits and checks access again.

## Verification

Use [traffic tests](test/traffic.test.ts) for packet boundaries and PNG pixels.
Run the [writer tests](../../../apps/server/test/computers/control/writer-lease.test.ts)
for incomplete messages and expiry, the [view tests](../../../apps/server/test/computers/viewing/live-view.test.ts)
for delivery and revocation, and the [screenshot tests](../../../apps/server/test/computers/desktop/screenshots.test.ts)
for complete images, replay and refusal. See [test setup](README.md#how-to-run-or-test-it).
