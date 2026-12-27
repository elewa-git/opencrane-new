# Temporary desktop control

Only the requester may ask to take control of an assistant’s desktop.

## What it is responsible for

Check the requester and current desktop permission before saving a request.
Recognise a retry and recover the original result.

## Main files

- [takeover-desktop-access.ts](takeover-desktop-access.ts) checks direct and group grants.
- [takeover.ts](takeover.ts) checks who can request control, save an intent or return a lease.
- [Control types](control.types.ts) describe the attempt and its final permission check.
- [takeover-errors.ts](takeover-errors.ts) identifies control conflicts and requests by another member.
- [takeover-refusals.ts](takeover-refusals.ts) records refusals and recognises a retry.

## How it connects

[Server](../../../../../apps/server/src/computers/README.md) identifies the signed-in member.
[Leases](../../leases/README.md) checks the writer session.
[Viewing](../../../viewing/README.md) checks access to the current desktop.
[Conversations](../../../../conversations/README.md) checks who can use the session.
The [chat bridge](../../../../../apps/server/src/chat/bridge/bridge-control.ts)
uses the [stop command](../../../../../apps/server/src/computers/desktop/stop-executor.ts)
and passes the reply to [Pausing](../../pausing/README.md).
The [watcher](../../../../../apps/server/src/chat/bridge/bridge-deadline.ts)
can record a timeout even when the computer is offline.
The production switch for taking control remains off.

## How to run or test it

Use the [Server test services](../../../../../apps/server/test/README.md) from the repository root.

```sh
nice -n 10 npx vitest run apps/server/test/computers/control/takeover.test.ts
```
