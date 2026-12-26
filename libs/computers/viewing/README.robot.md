# Desktop viewing contracts

For people, read [README.md](README.md) first.

Server imports each operation directly. Read [the package exports](package.json)
for the full list of supported paths.

## Access checks

Server imports `@opencrane/computers-viewing/access` to check viewing and
screenshots. The earlier of the supplied deadline and 1,200 ms limits the
check. This leaves time to stop delivery before the 1,500 ms lease expires.
Read chat access, closure and removal together. A late result cannot extend
the lease. An ordinary message does not change who can view the desktop.

`@opencrane/computers-viewing/control-access` checks the saved desktop grant.
A group grant also requires current membership and applied permissions.
Check the positions again before the write. A removal cannot be undone by
a stale permission in OpenFGA. The production control switch stays off.

Before enabling control, verify that removal from a group which grants only
desktop access also prevents a pending control request from being saved.
The desktop check confirms the group before the write. The command also
checks access during the append. Coverage for a change between these two
checks is still missing.

## Viewing lease

Server uses `@opencrane/computers-viewing/lease` for admission and renewal.
Use [Protocol](../../protocol/computers/viewing/src/live-view.ts) for the notice fields
and [the shared time limit](../../protocol/computers/viewing/src/lease-values.ts)
for `viewLeaseMs`. Viewing counts that time from the start of a successful check.
Only `ViewLeaseStatus.Valid` and `ViewLeaseStatus.Paused` cross the socket.
While the first check runs or after viewing ends, no deadline is available.
Retry an unavailable answer for up to five seconds during admission.
After admission start a check every 250 ms, with at most five checks pending.
The limit is 1,500 ms. Ignore a result that
takes more than 1,200 ms. Pause when permission expires, even if the timer
has been delayed. Resume only with at least 500 ms left. Refuse a changed
computer immediately. End a view after ten seconds without confirmation.

The [lease tests](../../../apps/server/test/computers/viewing/delivery/view-lease.test.ts) use a
controllable clock to cover expiry, overlapping checks and lost access.

## Server inputs

Use `@opencrane/computers-viewing/options` for the desktop connection types.
`ViewAccessOptions` adds a deadline to the same participation facts used by
Conversations. `LiveViewOptions` also requires a member lookup and an `open`
function. Its optional timing callback reports the outcome of the Pod lookup.
Server still owns the WebSocket and handles disconnects.

Import the stop request and callback from `@opencrane/computers-viewing/control-options`.
`StopExecution` accepts a `StopInput` with the computer ID, generation, Pod UID,
takeover ID and affected turn IDs. Server keeps the socket open and checks
that the signed request still applies when the supervisor replies.

## Pause requests

[`@opencrane/computers-viewing/pausing`](src/control/bridge-pausing.ts)
checks the generation, Pod UID, takeover ID and sorted turn IDs. It saves
`takeover.pausing` only from `requested`. A subsequent `takeover.paused`
requires the same supervisor epoch, a complete proof and an empty desktop
inventory. Each transition uses the expected computer stream position and
checks the saved event against the original data. No new read of the whole
computer stream is needed.

The [bridge](../../../apps/server/src/chat/bridge/bridge-control.ts) and its
[watcher](../../../apps/server/src/chat/bridge/bridge-deadline.ts) use
[`@opencrane/computers-viewing/pause-time`](src/control/pause-observation.ts).
Both consult the [same observation](src/control/bridge-pause-time.ts) as the
writer. Only the writer and the observation functions can import the internal deadline
and its saved times. Each observation belongs to one event store, silo, assistant
and takeover ID.
The deadline is thirty seconds after the saved request, capped at thirty
seconds from the first observation on this server. A later poll can shorten
it. A new process must start from the saved time again.

If the request expires in `requested` or `pausing`, `saveFailed` has a
separate ten seconds to record `pause_timeout`. Each read back of a saved
event has its own ten seconds. [Pause tests](../../../apps/server/test/conversations/bridge/bridge-pausing.test.ts)
check the replies and [deadline tests](../../../apps/server/test/conversations/bridge/access/bridge-deadline.test.ts)
cover clock changes and cleanup.

## Desktop connection

The [package image](../../../infra/package/Dockerfile) supplies `kubectl`
in `/usr/local/bin`. The desktop connection and stop command both use this
Kubernetes client. When running Server locally, keep it on the executable path.

[Server](../../../apps/server/src/computers/desktop/desktop.ts) supplies `desktopConnection`.
Server passes its kubeconfig path and namespace. Before opening the stream,
match the Pod name, UID and computer label and reject a Pod marked for deletion.
The process inside the Pod checks its own UID again. Desktop credentials stay
inside the Pod. The connection closes with its child process.

[Server](../../../apps/server/src/computers/desktop/stop-executor.ts) supplies `executorStop` to the
chat bridge. The command ignores stderr, stops after 15 seconds and rejects
outputs above 16,384 bytes. It accepts JSON and keeps the original keys.
The [transport tests](../../../apps/server/test/computers/desktop/executor-stop.test.ts) check
that unexpected fields reach the strict receipt check. The bridge pairs
the reply with the current bridge epoch after checking that the connection
and time limit still allow the transition.

The [connection fixture](../../../apps/server/test/computers/desktop/desktop-connection.test.ts)
checks the Pod lookup and stream with a local command. The
[live check](../../../apps/server/test/computers/viewing/pods/live-view-k3d.test.ts) needs k3d.

## Timing

Import `timeStage` from [Viewing timing](src/view-timing.ts) through
`@opencrane/computers-viewing/timing`. It reports a start when requested,
then the elapsed time on success or failure. The caller receives the original
failure. A timing callback receives an Error or, for other rejected values,
only the duration with an undefined error. Server chooses the log
level, fields and session ID for each operation.

The same timing module defines `ViewStage` for each measured operation,
`ViewOutcome` for the result and `ViewPhase` for each access check. Only the
Pod lookup stage reaches the desktop adapter. Server also records when the
first bytes arrive and when the browser receives its first picture.

Use [`@opencrane/computers-viewing/lease`](src/view-lease.ts) to describe a
check to the [Server logger](../../../apps/server/src/computers/viewing/view-timing.ts).
`relativeLeaseExpiry` returns `validUntil` in milliseconds since the session
started. It omits the field if either time is missing. `leaseCheckDetails`
includes the phase and the time of the check. These values do not renew access.

`checkOutcome` reports `unavailable` only for `ViewCheckUnavailable` and
`denied` for other errors. `checkFailureDetails` includes the unavailable
check's boundary without its message. See the [timing tests](../../../apps/server/test/computers/viewing/delivery/live-view-timings.test.ts)
and [outage tests](../../../apps/server/test/computers/viewing/live-view-unavailable.test.ts).

## Desktop traffic

Server supplies the authenticated stream after Viewing confirms access.
In `@opencrane/computers-viewing/streams`, `viewerStream` and
`desktopStream` check Remote Framebuffer (RFB) messages in each direction.
`captureDesktop` from `@opencrane/computers-viewing/capture` requests a raw frame
with a ten-second deadline and a 4 MiB pixel limit. It closes the supplied stream
on success or failure. Server owns the file
scan, second access check and append. See [screenshots](../../../apps/server/README.robot.md#authorised-screenshots).

## Requests and retries

`@opencrane/computers-viewing/control` checks the requester, last human message
and computer generation. Requests use the reviewed computer position. Refusals
use a separate stream for the attempt. A retry must match the original actor,
command and request. Status reads show affected turns only to the requester.
Server reads the refusal classes from `@opencrane/computers-viewing/control-errors`.
The code that records and verifies a refusal stays private to Viewing.
Server owns the HTTP switch and keeps it disabled.

## Internal control operations

The production HTTP switch and writer relay remain disabled. Internal tests use
`@opencrane/computers-viewing/writer-lease`. Its operations `grantWriter`,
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
nice -n 10 npx vitest run apps/server/test/computers/desktop/screenshots.test.ts apps/server/test/computers/viewing/live-view.test.ts
```
