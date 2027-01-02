# Member and inventory modules

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [People read projections](../../README.md) › [Member and inventory projections](../README.md) › Member and inventory modules

Start with the member list to see how joining and leaving are recorded. Then read the
inventory files to see how a person's past work is found.

## Main files

- [models](models/README.md) — Names the tables behind the member list
- [members.ts](members.ts) — Applies member events and keeps the current list
- [member-identity.infra.ts](member-identity.infra.ts) — Links members to their sign-in accounts
- [member-ownership.infra.ts](member-ownership.infra.ts) — Applies ownership changes and keeps at least one
  owner
- [member-event-field.logic.ts](member-event-field.logic.ts) — Reads a required field from a member event
- [inventory-index.infra.ts](inventory-index.infra.ts) — Records which histories mention each person, team or
  assistant
- [inventory-inputs.ts](inventory-inputs.ts) — Finds those histories for a departure review

[Verification](../README.robot.md#verification)
