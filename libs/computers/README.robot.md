# Computers

For people, read [README.md](README.md) first.

## Desktop traffic

Import from `@opencrane/computers`. The library reads no environment settings.
Server checks access and supplies an authenticated stream. `viewerStream` and
`desktopStream` check Remote Framebuffer (RFB) messages in each direction.
`captureDesktop` requests a raw frame with a ten-second deadline and a 4 MiB pixel
limit. It closes the supplied stream on success or failure. Server owns the file
scan, second access check and append. See [screenshots](../../apps/server/README.robot.md#authorised-screenshots).

## Internal control operations

The production HTTP switch and writer relay remain disabled. `grantWriter`,
`renewWriter`, `returnWriter` and `endWriter` use the computer stream.
Event Store prepares the event with the existing `models` principal.
Callers supply access checks. `WriterSlot` admits one session for a given silo and
assistant in this process. A new process has its own `writerProxyInstanceId`.
`writerStream` checks the slot before forwarding input. The original expiry limits
renewals. Closure without proof leaves work paused. See the
[server control contract](../../apps/server/README.robot.md#saved-requester-writer-lease-part-of-58).

## Tests

Use the commands in [the package guide](README.md#how-to-run-or-test-it) for
writer leases. The following tests also need local Docker services.

```sh
nice -n 10 npm test -- apps/server/test/screenshots.test.ts apps/server/test/live-view.test.ts
```
