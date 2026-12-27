# Side conversation hold and recovery

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Side conversations](../README.md) › Side conversation hold and recovery

**Holding early side conversation turns until activation finishes and resuming stalled starts**

A side conversation start pauses or awaits activation → **Recovery finishes pending stages and admission holds early turns** → The bridge admits the first turn once ready

Interrupted setup or an early first turn can leave a side conversation half-built or running
before its activation is recorded. Gating unready turns and resuming unfinished requests
prevents lost setup work and repeated stages.

## Where it fits

Turn bridge admission code checks whether a side conversation must wait before delivery and
when a computer reports its first turn, and the server recovery runner resumes queued requests.
Callers receive a hold decision for the bridge or a recovery outcome that leaves uncertain rows
for a later pass.

### Business logic

```mermaid
flowchart TD
  decision{"Are matching activation and the private gateway ready?"} -->|Yes| accepted["Pass the side conversation to gateway checks"]
  decision -->|No| other["Hold the first turn until both are available"]
```

- Side conversations requiring a confirmed first input stay held until a matching activation
  and the private gateway are both available.
- Recovery checks each queue reference against the authoritative saved request event and
  finishes remaining stages without starting a turn.
- Each recovery pass reads at most 32 requests and leaves races or uncertain outcomes eligible
  for another attempt.

[Turn admission holds and request recovery](src/README.md) · [Technical guide](README.robot.md)
