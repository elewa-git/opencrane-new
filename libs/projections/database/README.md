# Projection database adapters

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › Projection database adapters

**Reading and updating OpenCrane's saved views**

Service supplies its database → **Adapter runs queries and listens for changes** → Service reads or updates a view

When an administrator changes a person's access or adds a tool, other parts of OpenCrane need
to see that change. They read it from saved views, which are database tables copied from the
event log. These adapters help services notice changes that arrive while they are still
catching up.

## Where it fits

The admin service, the budget commands and the operations workers use these adapters with a
PostgreSQL database they already manage. They use the results to look up members, tools and
computers, and to take turns when only one of them may write.

### Business logic

```mermaid
flowchart TD
  decision{"Can the lock be cleared safely?"} -->|Yes| accepted["Reuse the connection"]
  decision -->|No| other["Discard the connection"]
```

- A service starts listening for changes before its first read, so it does not miss one saved
  while it catches up.
- Waiting for a lock has a time limit, so a cancelled request can leave before the current
  writer finishes.

[Database adapters](src/README.md) · [Database harness and lock tests](test/README.md) · [Technical guide](README.robot.md)
