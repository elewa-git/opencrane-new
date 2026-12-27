# Computer pause checks

Check a request against the supervisor’s receipts before changing the saved control state.

## What it is responsible for

Keep the deadline with the code that saves each reply. The bridge may read the
remaining time. Only the writer and the observation functions can access the stored times.

## Main files

- [Stop inputs](options.types.ts) identify the exact Computer, takeover and turns to stop.
- [Pause evidence](pause.types.ts) keeps the supervisor reply with the bridge that received it.
- [Pause records](bridge-pausing.ts) check the supervisor’s reply and save each change.
- [Request times](bridge-pause-time.ts) keep the original time limit across polls.
- [Observation](pause-observation.ts) checks the time left or forgets a finished request.

## How it connects

[Server](../../../../../apps/server/src/chat/bridge/README.md) owns the connection
and the [stop command](../../../../../apps/server/src/computers/desktop/stop-executor.ts).
The writer uses [control events](../../../../events/computers/control/README.md) and
[Event Store](../../../../event-store/main/README.md) to save and verify the result.

## How to run or test it

Run the [receipt and deadline checks](../README.md#how-to-run-or-test-it).
