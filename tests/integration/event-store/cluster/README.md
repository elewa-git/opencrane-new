# Cluster resilience tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Event store integration suites](../README.md) › Cluster resilience tests

**Checking JetStream failover, quorum, provisioning, and route TLS locally**

Launch local NATS cluster fixtures → **Test failover, quorum, and routes** → Confirm durability and refusal rules

Platform maintainers changing cluster setup, TLS route rules, or provisioning timeouts need
confidence in durability under node loss and strict peer authentication. Gaps here risk
dropping acknowledged events during failover or allowing untrusted peers onto cluster routes.

## Where it fits

Local Vitest runs launch temporary broker, cluster, and certificate fixtures to execute these
tests with no production callers. The resulting test report tells maintainers whether failover,
quorum, and route checks hold.

### Business logic

```mermaid
flowchart TD
  decision{"Is the peer route certificate valid and listed?"} -->|Yes| accepted["Accept the cluster route connection"]
  decision -->|No| other["Refuse the route connection"]
```

- Acknowledged events survive stream leader loss and peer rejoin, and writes are refused when
  cluster quorum is absent.
- Cluster routes accept only current certificates from the expected CA for a listed peer name,
  rejecting plaintext, missing, foreign, expired, unlisted, and client certificates.
- Storage provisioning avoids repeating after an uncertain reply and reports unavailable after
  the five-second management timeout.

[Cluster integration suites](test/README.md) · [Technical guide](README.robot.md)
