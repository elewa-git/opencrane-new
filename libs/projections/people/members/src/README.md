# Member and inventory modules

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [People read projections](../../README.md) › [Member and inventory projections](../README.md) › Member and inventory modules

Start with the member list to see how joining and leaving are recorded. Then read the
inventory files to see how a person's past work is found.

## Main files

- [models](models/README.md) — Names the tables behind the member list
- [members.ts](members.ts) — Applies member events and keeps the current list
- [member-identity.ts](member-identity.ts) — Links members to their sign-in accounts
- [member-ownership.ts](member-ownership.ts) — Applies ownership changes and keeps at least one
  owner
- [member-event-field.ts](member-event-field.ts) — Reads a required field from a member event
- [inventory-categories.ts](inventory-categories.ts) — Names the kinds of history a departure review
  covers
- [inventory-index.ts](inventory-index.ts) — Records which histories mention each person, team or
  assistant
- [inventory-inputs.ts](inventory-inputs.ts) — Finds those histories for a departure review

[Verification](../README.robot.md#verification)
