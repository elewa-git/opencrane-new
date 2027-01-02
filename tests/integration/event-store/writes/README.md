# Event store write tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Event store integration suites](../README.md) › Event store write tests

**Validating append semantics against a local NATS broker**

Start local NATS broker fixture → **Run append and race test cases** → Review failures in write handling

Engineers updating the event store or event schemas rely on this test-only suite to catch
duplicate writes, lost acknowledgements, and subject mismatches. Regressions here could
double-record commands or corrupt conversation or account access histories.

## Where it fits

Vitest runs these local suites against a temporary NATS broker fixture whenever maintainers
verify storage changes. Returned assertion results highlight append, race, or lookup
regressions before code merges.

### Business logic

```mermaid
flowchart TD
  decision{"Does a stale write match a later event?"} -->|Yes| accepted["Return the existing stored position"]
  decision -->|No| other["Refuse the write without saving"]
```

- Duplicate commands are matched by principal and subject, rejecting copies from other silos or
  mismatched subjects.
- Malformed events and stale positions without an existing copy are refused without writing new
  records.
- Write retries continue across broker restarts and no-responder errors up to the ten-second
  deadline before reporting unavailable.

[Write integration suites](test/README.md) · [Technical guide](README.robot.md)
