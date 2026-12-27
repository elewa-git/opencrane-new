# Delegated task history checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Delegated task history checks

**Tracing work passed between tasks and the spending attached to it**

Delegated tasks and their outcomes are saved as events → **These tests rebuild the task tree from that history** → A developer compares the rebuilt tree and totals with the record

Someone reviewing a large bill needs to see which task led to which cost. If replay also
granted authority, reading old history could open the way to new calls.

## Where it fits

No production caller is recorded. Developers use this suite when changing delegation events,
budget replay or the delegation projection, and its results show whether history and spending
still agree.

### Business logic

- Rebuilding past work neither starts a task nor grants permission to make a call

[Delegation replay](test/README.md) · [Technical guide](README.robot.md)
