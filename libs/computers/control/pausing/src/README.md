# Computer pause checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Computers](../../../README.md) › [Desktop control](../../README.md) › [Pausing for desktop control](../README.md) › Computer pause checks

**Taking over an assistant's desktop**

Supervisor sends a stop receipt → **Receipt is checked against the request** → Pause result is saved

A late or mismatched reply could make a busy desktop look safe to use. This code compares
each supervisor receipt with the exact Computer, takeover and turns that were asked to stop.
It saves a change only after those checks.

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

### Business logic

- The original deadline continues across polls, so asking again gains no extra time.

<details>
<summary>Technical details</summary>

Check a request against the supervisor’s receipts before changing the saved control state.

</details>

## How to run or test it

Run the [receipt and deadline checks](../README.md#how-to-run-or-test-it).
