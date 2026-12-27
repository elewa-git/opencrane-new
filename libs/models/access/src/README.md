# Access source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model access](../README.md) › Access source

Start with the grant handling to see which events lead to access and which earlier decisions
are kept.

## Main files

- [models](models/README.md) — Describes whether a member has finished the welcome steps
- [access-change-errors.ts](access-change-errors.ts) — Preserve refusal reasons and flag results
  that need checking
- [access-projection.ts](access-projection.ts) — Describe saved grants and how far the access
  tables have progressed
- [grants.ts](grants.ts) — Apply automatic grants and migrate existing ones during upgrade
- [memory-onboarding.logic.ts](memory-onboarding.logic.ts) — Find out whether a member may have personal
  Memory yet

[Verification](../README.robot.md#verification)
