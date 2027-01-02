# Turn activity

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model decision support](../../README.md) › [Current turn and access checks](../README.md) › Turn activity

Start with the activity reader. It loads the history and then uses the change rules to check for
later events.

## Main files

- [models](models/README.md) — Describes the turn to read and the limits on reading it
- [decision-activity.ts](decision-activity.ts) — Read a turn and confirm that nothing ended it
  while access was checked
- [activity-changes.logic.ts](activity-changes.logic.ts) — Decide which later events end a decision in
  progress
- [queued-message.logic.ts](queued-message.logic.ts) — Find the message that asked for a turn

[Verification](../README.robot.md#verification)
