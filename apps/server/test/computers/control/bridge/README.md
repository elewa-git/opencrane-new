# Control over the Computer connection

Check when a Computer must pause work and how Server knows that it has stopped.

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

[Server’s chat handlers](../../../../src/chat/README.md) send commands over WebSockets.
The [test Computer](../../../../../computer/test/bridge/README.md) answers control requests.
The [test clock](../../../support/desktop/takeover-clock.ts) can move the system clock
back without extending the original deadline.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/control/bridge
```
