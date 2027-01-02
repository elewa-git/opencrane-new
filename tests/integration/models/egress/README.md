# Outbound connection checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Outbound connection checks

**Opening a limited outbound connection and keeping a record of how it ended**

A relay is registered for an approved destination and time limit → **These checks cover its destination permission, gateway, relay and closing record** → A developer compares the saved receipt with the connection's outcome

A destination name can resolve to a private address after approval. Without a reliable closing
record, an investigator cannot tell where a connection went or when it stopped.

## Where it fits

Work on the egress guard, gateway or relay calls for this suite. Its results help the developer
locate a gap in destination permission, connection limits or closing records. The
[managed startup tests](../startup/README.md) check how relay receipts are recovered during startup.

### Business logic

```mermaid
flowchart TD
  decision{"Are all resolved addresses public?"} -->|Yes| accepted["Pin a checked address"]
  decision -->|No| other["Refuse the connection"]
```

- Every new connection resolves its destination again before an address is pinned.
- Competing closures and redelivery produce one durable close receipt.

[Destination checks and closing records](test/README.md) · [Technical guide](README.robot.md)
