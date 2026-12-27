# Control over the Computer connection

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Computer access](../../README.md) › [Computer control](../README.md) › Control over the Computer connection

**Taking over a Computer**

Request control → **Confirm the Computer stopped** → Hand over the desktop

Before a person takes control, the Computer must pause its work and confirm that it has
stopped. These tests drop connections, delay uploads and lose replies during that pause. A
failure could mean that a reconnecting Computer carries on working after a stop request,
gains extra time beyond the original deadline or loses messages queued when a conversation
closes.

## What it is responsible for

Prevent a reconnect or a delayed upload from bypassing a request to take control.
Check a Computer’s acknowledgement against the saved request, including the original
deadline. Keep queued messages intact when a conversation closes.

## Main files

- [Control requests](bridge-gate.test.ts) check signatures, receipts and the order of
  messages when a Computer reconnects.
- [Work in progress](bridge-control.test.ts) checks turn closure, private process exits,
  uploads, shutdown and recovery after a lost reply.

## How it connects

Server's chat handlers send the stop commands, and a test Computer answers them so that each
acknowledgement can be compared with the saved request. Temporary desktop control is
switched off in ordinary use, so passing tests do not mean members can take over.

[Server’s chat handlers](../../../../src/chat/README.md) send commands over WebSockets.
The [test Computer](../../../../../computer/test/bridge/README.md) answers control requests.
The [test clock](../../../support/desktop/takeover-clock.ts) can move the system clock
back without extending the original deadline.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/control/bridge
```
