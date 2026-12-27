# Temporary NATS cluster for tests

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Temporary NATS cluster for tests

**Checking event storage when several servers must work together**

A cluster test asks for several connected servers → **The fixture starts them and waits for routes, metadata and storage readiness** → The test examines failover, quorum or routing behaviour

People rely on saved events remaining available when a server fails. Testing a half-formed
cluster could hide a real failover fault or report one that does not exist.

## Where it fits

Failover, quorum, route and bootstrap tests request a temporary cluster. They use its peers to
check how event storage behaves across several servers.

### Business logic

```mermaid
flowchart TD
  decision{"Was stream placement refused?"} -->|Yes| accepted["Try again until the deadline"]
  decision -->|No| other["Accept success or report the failure"]
```

- A cluster is ready only when every required route is present
- Waiting ends at a fixed deadline and reports the last observed state

[Cluster fixture and readiness checks](test/README.md) · [Technical guide](README.robot.md)
