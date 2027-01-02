# Clock and read retry tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Event Store](../../../README.md) › [NATS event store access](../../README.md) › [NATS connection and clock](../README.md) › Clock and read retry tests

These local tests guard against missed caller deadlines, uncancelled timers and stalled event
store reads during transient broker outages.

## Main files

- [clock.test.ts](clock.test.ts) — Verify manual sleep control, deadline cancellation and
  isolated duplicate-window shortening on a disposable broker
- [read-retry.test.ts](read-retry.test.ts) — Check one-second outage bounds, caller aborts,
  immediate missing-stream errors and recovery after event-loop stalls

[Verification](../README.robot.md#verification)
