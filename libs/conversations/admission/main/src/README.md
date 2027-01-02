# Admission flow

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Conversations](../../../README.md) › [Conversation Admission](../../README.md) › [Turn Admission](../README.md) › Admission flow

Start with the main admission routine because it sets the order of the access, restriction and
budget checks.

## Main files

- [admission.schema.ts](admission.schema.ts) — Defines the validation schema for turn admission
  data
- [admission.ts](admission.ts) — Checks a turn before the Computer starts it
- [admission.types.ts](admission.types.ts) — Describes turn inputs, context and reported
  outcomes
- [child-turn.ts](child-turn.ts) — Admits the first turn of a side conversation
- [child-turn.types.ts](child-turn.types.ts) — Describes the data and checks for a side
  conversation start

[Verification](../README.robot.md#verification)
