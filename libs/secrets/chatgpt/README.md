# Personal ChatGPT Grant Store

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Secrets](../README.md) › Personal ChatGPT Grant Store

**Linking, renewing, using and disconnecting a member's personal ChatGPT grant**

ChatGPT admission starts → **Store or read member grant** → Continue link or send

Members can reconnect, renew or disconnect while sends begin, so overlapping file writes could
damage an active grant or leave a failed reconnect broken. Per-member queuing and private
staging keep an existing grant usable until a replacement is published.

## Where it fits

ChatGPT admission modules in Models for linking, planning, renewal, provider setup and
responses call this library. They receive the stored grant or completed update result to manage
linking, renewal, disconnection or sending.

### Business logic

```mermaid
flowchart TD
  decision{"Is the member grant file absent?"} -->|Yes| accepted["Report member as unlinked"]
  decision -->|No| other["Read grant or fail closed"]
```

- Grant updates and send starts run one at a time per member, and a disconnect still executes
  after an earlier save failure.
- A replacement grant is staged privately and swapped in by one rename only after rechecking
  permission.

[ChatGPT Grant Storage](src/README.md) · [Technical guide](README.robot.md)
