# The event log

[OpenCrane](../../README.md) › [Spikes](../README.md) › The event log

**Choosing where events are kept**

Ask how to keep the event log → **Test NATS JetStream as the store** → Record the event log decision

OpenCrane needs a dependable place to keep its log of events. This early experiment checked
whether NATS JetStream, a system for storing and passing on messages, could do that job. The
answer was yes, and the result was recorded as a decision.

Maintainers can read this record to see the evidence behind the event log decision, and
current code reads no files from this folder.

This experiment checked whether NATS JetStream could keep OpenCrane's event log.
The result is recorded in [the event log decision](../../docs/adr/0001-event-store-nats-jetstream.md).
Current code does not read files from this folder.
See [the experiment record](README.robot.md).
