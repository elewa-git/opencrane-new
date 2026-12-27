# Outbound connection relay

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Isolation](../../README.md) › [Network checks](../README.md) › Outbound connection relay

**Letting an assistant reach an approved network destination**

A permit names the approved destination → **The relay carries the connection while access stays current** → The close record is saved to the event store

An operator needs an outbound connection to end when its access expires or is revoked. The
saved record then shows why it closed, even if a restart interrupted the first attempt to save
it.

## Where it fits

The agent gateway supplies the local listener and uses the recovery entry to pair new permits
with their close records. The admission code in Models uses the relay registry, which reports
each connection outcome once.

### Business logic

```mermaid
flowchart TD
  decision{"Is access still current?"} -->|Yes| accepted["Keep the connection open"]
  decision -->|No| other["Close both sides and record why"]
```

- Each permit can be reserved once.
- Evidence must match the installation, permit and destination it was recorded for.

[Relay and receipt source](src/README.md) · [Technical guide](README.robot.md)
