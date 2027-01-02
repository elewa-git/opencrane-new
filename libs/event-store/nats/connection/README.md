# NATS connection and clock

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Event Store](../../README.md) › [NATS event store access](../README.md) › NATS connection and clock

**Connecting services to the event store with bounded timing**

Provide TLS settings and clock → **Open connection and classify outages** → Run bounded event store reads

Workers, server modules and maintenance scripts depend on TLS enforcement and cancellable
timers to talk to the event store safely. Unchecked links could carry plain text traffic, and
unreliable clocks would break read deadlines.

## Where it fits

Operations workers, server startup, agent gateway installation and backup scripts invoke the
connection helper or outage check. JetStream, budget writer and model preparation modules
request a clock, giving callers a TLS connection, an unavailability result or cancellable timer
control.

### Business logic

```mermaid
flowchart TD
  decision{"Is TLS configured?"} -->|Yes| accepted["Start the NATS connection"]
  decision -->|No| other["Refuse to start"]
```

- Connections must have TLS configured before starting.
- Default timing uses monotonic time and cancellable timers, and callers may inject a manual
  clock for deterministic deadlines.

[Connection and clock modules](src/README.md) · [Clock and read retry tests](test/README.md) · [Technical guide](README.robot.md)
