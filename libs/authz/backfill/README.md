# Safe replay of older role changes

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Authz](../README.md) › Safe replay of older role changes

**Bringing older membership and ownership records into current permissions**

Older role and ownership events are read from the log → **Their order and original authority are checked** → The caller decides whether to apply the change

Old events can arrive after newer decisions have been made. Checking their order helps prevent
a past role change from undoing a member's current access.

## Where it fits

The members module in the main authorisation library uses these checks when handling saved role
and ownership events. The result tells it whether an older event may still affect permissions.

### Business logic

```mermaid
flowchart TD
  decision{"Did the legacy change come before ownership was seeded?"} -->|Yes| accepted["It may be considered"]
  decision -->|No| other["It is not allowed"]
```

- A legacy role change counts only if it came before ownership was seeded
- A transfer is judged by who held authority when it was saved

[Backfill source](src/README.md) · [Saved history tests](test/README.md) · [Technical guide](README.robot.md)
