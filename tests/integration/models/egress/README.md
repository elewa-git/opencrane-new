# Outbound connection checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Outbound connection checks

**Opening a limited outbound connection and keeping a record of how it ended**

A relay is registered for an approved destination and time limit → **These checks probe its address checks, closure and recovery** → A developer compares the saved receipt with the connection's outcome

A destination name can resolve to a private address after approval. Without a reliable closing
record, an investigator cannot tell where a connection went or when it stopped.

## Where it fits

Work on the egress guard, relay or startup recovery calls for this suite. Its results help the
developer locate a gap in address checking, connection limits or saved evidence.

### Business logic

```mermaid
flowchart TD
  decision{"Are all resolved addresses public?"} -->|Yes| accepted["Pin a checked address"]
  decision -->|No| other["Refuse the connection"]
```

- Every new connection resolves its destination again before an address is pinned.
- Competing closures and redelivery produce one durable close receipt.

[Destination checks and closing records](test/README.md) · [Technical guide](README.robot.md)
