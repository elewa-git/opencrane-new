# Computer control pause contracts

## Stop request

Import the stop request and callback from `@opencrane/computers-control-pausing/options`.
`StopExecution` accepts a `StopInput` with the computer ID, generation, Pod UID,
takeover ID and affected turn IDs. Server keeps the socket open and checks
that the signed request still applies when the supervisor replies.

## Pause requests

[`@opencrane/computers-control-pausing/writer`](src/bridge-pausing.ts)
checks the generation, Pod UID, takeover ID and sorted turn IDs. It saves
`takeover.pausing` only from `requested`. A subsequent `takeover.paused`
requires the same supervisor epoch, a complete proof and an empty desktop
inventory. Each transition uses the expected computer stream position and
checks the saved event against the original data. No new read of the whole
computer stream is needed.

The [control phase list](../../../auth/computers/src/models/control-phase.model.ts) names the
phases. [Control events](../../../events/computers/control/src/control.ts)
name the saved events and check the generation. The stop receipt requires the
stricter [record ID](../../../events/fields/src/ids.ts) for each affected turn.
The [event envelope](../../../events/envelope/src/envelope.ts) identifies Server
as the system that recorded the change. Check the
[append result](../../../event-store/receipts/src/append-receipt.ts)
before reading the saved event. The original phase stays in the command ID
so a retry names the same command.

The [bridge](../../../../apps/server/src/chat/bridge/bridge-control.ts) and its
[watcher](../../../../apps/server/src/chat/bridge/bridge-deadline.ts) use
[`@opencrane/computers-control-pausing/observation`](src/pause-observation.ts).
Both consult the [same observation](src/bridge-pause-time.ts) as the
writer. Only the writer and the observation functions can import the internal deadline
and its saved times. Each observation belongs to one event store, silo, assistant
and takeover ID.
The deadline is thirty seconds after the saved request, capped at thirty
seconds from the first observation on this server. A later poll can shorten
it. A new process must start from the saved time again.

If the request expires in `requested` or `pausing`, `saveFailed` has a
separate ten seconds to record `pause_timeout`. Each read back of a saved
event has its own ten seconds. [Pause tests](../../../../apps/server/test/conversations/bridge/bridge-pausing.test.ts)
check the replies and [deadline tests](../../../../apps/server/test/conversations/bridge/access/bridge-deadline.test.ts)
cover clock changes and cleanup.

## Permitted callers

Only the bridge and deadline watcher can import the writer in production.
The [poller](../../../../apps/server/src/chat/turns/bridge-poll.ts) also imports
the observation functions so it can discard a completed deadline. The package
exports neither `bridge-pause-time.ts` nor the internal pause types.
[Dependency checks](../../../../scripts/dependency-graph.test.mjs) cover copied
callers, dynamic test imports and attempts to export the deadline.

## Verification

Run the [package checks](README.md#how-to-run-or-test-it). The
[Server bridge tests](../../../../apps/server/test/computers/control/bridge/README.md)
also exercise the signed connection with test services. Never enable temporary
control to run these tests.
