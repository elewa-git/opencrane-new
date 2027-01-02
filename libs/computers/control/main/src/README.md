# Temporary desktop control

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Computers](../../../README.md) › [Desktop control](../../README.md) › [Temporary desktop control](../README.md) › Source

**Taking over an assistant's desktop**

Server identifies the signed-in member → **Requester and desktop access are checked** → Request or refusal is saved

A colleague in the same chat should be unable to take over a desktop for work someone else
requested. This code checks who asked and whether they still have desktop permission. The
production switch for taking control remains off.

## What it is responsible for

Check the requester and current desktop permission before saving a request.
Recognise a retry and recover the original result.

## Main files

- [takeover-desktop-access.ts](takeover-desktop-access.ts) checks direct and group grants.
- [takeover.ts](takeover.ts) saves one checked request for control or records why it was refused.
- [control-request.schema.ts](control-request.schema.ts) checks the fields that identify a request.
- [control-access.procedure-step.ts](control-access.procedure-step.ts) checks the requester's permissions and later chat changes.
- [computer-control-facts.logic.ts](computer-control-facts.logic.ts) finds who has control and which open
  turns a request would pause.
- [control-status.procedure.ts](control-status.procedure.ts) shows who has control without revealing private work.
- [requester-writer.procedure.ts](requester-writer.procedure.ts) starts, renews and returns the requester's desktop input.
- [Control types](control.types.ts) describe the attempt and its final permission check.
- [takeover-errors.ts](takeover-errors.ts) identifies control conflicts and requests by another member.
- [takeover-refusals.ts](takeover-refusals.ts) records refusals and recognises a retry.
- [models](models/README.md) — Describe the data these files pass around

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

### Business logic

- Desktop permission may come from a direct grant or a group.
- A retry recovers the original result, including an earlier refusal.

## How to run or test it

Use the [Server test services](../../../../../apps/server/test/README.md) from the repository root.

```sh
nice -n 10 npx vitest run apps/server/test/computers/control/takeover.test.ts
```
