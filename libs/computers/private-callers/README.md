# Private turn callers

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Computers](../README.md) › Private turn callers

**Handling a private chat turn on a Computer**

A Computer issues short-lived credentials for a private turn → **The registry matches each request to its active turn** → Access ends when the turn closes or its grant expires

A private turn may involve content that ordinary callers should not reach. Tying each request
to one live turn stops an expired credential from being accepted as an ordinary caller.

## Where it fits

The Computer gateway proxy uses this package when handling private turn requests. It gets back
the matching active caller or a refusal, which decides whether the request continues as part of
that turn.

### Business logic

```mermaid
flowchart TD
  decision{"Does the request match a live private turn?"} -->|Yes| accepted["Continue within that turn"]
  decision -->|No| other["Refuse the request"]
```

- The Computer that issued a private turn credential keeps ownership of it
- A request must belong to the same turn and generation as its credential
- An expired private turn never falls back to the ordinary caller

[Private caller source](src/README.md) · [Technical guide](README.robot.md)
