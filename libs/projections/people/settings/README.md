# Personal settings projection

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [People read projections](../README.md) › Personal settings projection

**Remembering a member's welcome questions and answers**

Member answers a welcome question → **Answer is checked and saved** → Member's progress is shown

A member who returns to their welcome survey should find their own answers and the right next
step. Keeping progress in line with the event log means it can be restored if the database has
to be recovered.

## Where it fits

Welcome history asks which questions the member has answered and whether the survey can be
skipped. The Conversations library uses saved progress when showing the welcome in past
conversations.

### Business logic

```mermaid
flowchart TD
  decision{"Does the answer fit this member, step and welcome?"} -->|Yes| accepted["Save the answer"]
  decision -->|No| other["Refuse it and keep earlier progress"]
```

- Each welcome step accepts one answer, for the question chosen when that welcome began.
- An answer is refused if it belongs to another member, skips a step or comes from a different
  run of the welcome.

[Personal settings source](src/README.md) · [Survey restoration tests](test/README.md) · [Technical guide](README.robot.md)
