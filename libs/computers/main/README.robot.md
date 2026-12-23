# Computers

For people, read [README.md](README.md) first.

## Lifecycle

Import from `@opencrane/computers`. The library reads no environment settings.
Ops registers both handlers returned by `lifecycleHandlers`. The first creates a
personal assistant when requested and still allowed by membership. The second
claims a computer for an assistant or replaces its latest lost computer.

`watchComputers` follows the event log and compares each saved computer state with
Kubernetes. Ops supplies the client, token issuer, credential delivery function
and time limits. See [the worker contract](../../../apps/ops/README.robot.md#idle-polling)
for polling, retries and upgrades. `suspendComputer` requires the same ready state
and no open turns. `resumeComputer` accepts an expected computer ID and generation
and an optional deadline and cancellation signal. It checks the saved grant again
before returning a pass for the requested computer.

`history` reads one complete stream from its first event. Server uses it for
computer history in chat polling and closure. The existing read counts follow
[the implementation](src/lifecycle/lifecycle.ts) in the
[read inventory](../../../scripts/whole-stream-reads.json).

## Activity

The watcher calls `computerActivity().record` on one tracker as it reads events.
Human posts open turns. Completion and failure close them.
The idle period starts at the later of the computer becoming ready and its last
conversation activity. The extra hour for a new member starts at join or bootstrap,
ends on the first human post or removal and does not extend on survey changes.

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

Use the commands in [the package guide](README.md#how-to-run-or-test-it) for idle time
and writer leases. The following tests also need local Docker services.

```sh
nice -n 10 npm test -- apps/server/test/screenshots.test.ts apps/server/test/live-view.test.ts
```
