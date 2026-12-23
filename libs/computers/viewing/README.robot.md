# Desktop viewing contracts

For people, read [README.md](README.md) first.

Import from `@opencrane/computers-viewing` or the public `@opencrane/computers` entry point.

## Server inputs

`ViewAccessOptions` adds a deadline to the same participation facts used by
Conversations. `LiveViewOptions` also requires a member lookup and an `open`
function. Its optional timing callback reports the outcome of the Pod lookup.
Server still owns the WebSocket and handles disconnects.

`StopExecution` accepts a `StopInput` with the computer ID, generation, Pod UID,
takeover ID and affected turn IDs. The bridge checks the returned value before
recording that work has paused.

## Desktop traffic

Server checks access and supplies an authenticated stream. `viewerStream` and
`desktopStream` check Remote Framebuffer (RFB) messages in each direction.
`captureDesktop` requests a raw frame with a ten-second deadline and a 4 MiB pixel
limit. It closes the supplied stream on success or failure. Server owns the file
scan, second access check and append. See [screenshots](../../../apps/server/README.robot.md#authorised-screenshots).

## Internal control operations

The production HTTP switch and writer relay remain disabled. `grantWriter`,
`renewWriter`, `returnWriter` and `endWriter` use the computer stream.
Event Store prepares the event with the existing `models` principal.
Callers supply access checks. `WriterSlot` admits one session for a given silo and
assistant in this process. A new process has its own `writerProxyInstanceId`.
`writerStream` checks the slot before forwarding input. The original expiry limits
renewals. Closure without proof leaves work paused. See the
[server control contract](../../../apps/server/README.robot.md#saved-requester-writer-lease-part-of-58).

## Tests

Use the [caller tests](README.md#how-to-run-or-test-it) to check input refusal,
expiry and screenshot publication. The writer tests use the local NATS binary.
The screenshot and live view fixtures also need Docker and a disposable
PostgreSQL server in `PG_TEST_URL`. They start an OpenFGA service for access checks.
Screenshot tests start MinIO and ClamAV for storage and scanning.

```sh
nice -n 10 npx vitest run apps/server/test/screenshots.test.ts apps/server/test/live-view.test.ts
```
