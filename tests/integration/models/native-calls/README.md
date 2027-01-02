# Native model call checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Native model call checks

**Running paid model calls for an assistant and the child assistants it delegates to**

An assistant delegates work to a child → **These tests check access, scope and shared budget** → Maintainers review any broken rule before changing call handling

A child assistant spends from the same allowance as the work that started it. If its calls were
counted separately, a team could pay beyond the limit it agreed.

## Where it fits

A developer runs this package when changing native call decisions, delegation or budgets. The
results show which recorded rule no longer holds.

### Business logic

- Every child call must trace back to a checked root and count towards that root's allowance.

[Native call tests](test/README.md) · [Technical guide](README.robot.md)
