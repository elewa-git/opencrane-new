# Temporary desktop control

A short lease allows one session to send input while assistant work is paused.

## What it is responsible for

Check the lease and stop input when access or the lease expires. Keep work paused
when the computer cannot confirm that all pending input has finished.

## Main files

- [Pause evidence](pause.types.ts) keeps the supervisor reply with the bridge that received it.
- [Pause records](bridge-pausing.ts) check the supervisor's reply and save each change.
- [Request times](bridge-pause-time.ts) keep the original time limit across polls.
- [Server timing](pause-observation.ts) lets the bridge check the remaining time or clear a finished request.
- [takeover.ts](takeover.ts) checks who can request control, save an intent or return a lease.
- [takeover-errors.ts](takeover-errors.ts) identifies control conflicts and requests by another member.
- [takeover-refusals.ts](takeover-refusals.ts) records refusals and recognises a retry.
- [Stop inputs](options.types.ts) identify the exact computer, takeover and turns to stop.
- [writer-lease.ts](writer-lease.ts) saves lease changes and checks each writer session.

## How it connects

[Server](../../../../../apps/server/src/computers/README.md) identifies the signed-in member.
[Conversations](../../../../conversations/README.md) checks who can use the session.
The [chat bridge](../../../../../apps/server/src/chat/bridge/bridge-control.ts)
uses the [stop command](../../../../../apps/server/src/computers/desktop/stop-executor.ts)
and waits for the supervisor. The [watcher](../../../../../apps/server/src/chat/bridge/bridge-deadline.ts)
can record a timeout even when the computer is offline.
The production switch for taking control remains off.

## How to run or test it

Run from the repository root with the NATS test server available.

```sh
nice -n 10 npx vitest run apps/server/test/computers/control/writer-lease.test.ts
```
