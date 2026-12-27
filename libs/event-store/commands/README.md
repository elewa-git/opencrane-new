# Event writing

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Event Store](../README.md) › Event writing

**Recording an authorised change in the event log**

A caller authorises a change → **The library prepares the event or makes a checked write** → The event log holds the accepted record

Access can change while a write is being retried. Checking again stops a change being recorded
for someone who has just lost permission.

## Where it fits

Provider switch-on code uses the checked write when recording its decision. Routine and
membership code uses the event builder, which returns a complete event ready to append.

### Business logic

```mermaid
flowchart TD
  decision{"Did the write conflict?"} -->|Yes| accepted["Recheck access if the log has advanced in time"]
  decision -->|No| other["Keep the recorded event"]
```

- A conflicting write may be retried only while access and the original facts still hold
- Repeated attempts can keep the same command identity and tracing details

[Event writing source](src/README.md) · [Event writing tests](test/README.md) · [Technical guide](README.robot.md)
