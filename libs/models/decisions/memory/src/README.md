# Memory access source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model decision support](../../README.md) › [Memory access checks](../README.md) › Memory access source

Start with the context check, because it selects whose notes a turn may use and which grants
apply.

## Main files

- [models](models/README.md) — Describes the request and the history read for it
- [memory-context.ts](memory-context.ts) — Check turn, ownership and grants for Memory use
- [memory-activity.procedure-step.ts](memory-activity.procedure-step.ts) — Check that the request comes from a turn that is
  still running
- [memory-policy.procedure-step.ts](memory-policy.procedure-step.ts) — Read what the reviewed tool catalogue allows
- [memory-saved-grants.logic.ts](memory-saved-grants.logic.ts) — Match a saved grant to a member, assistant
  or group
- [loaded-memory.ts](loaded-memory.ts) — Recheck facts already loaded into a conversation
- [memory-preparation.ts](memory-preparation.ts) — Collect history and receipts before the final
  check
- [memory-prepare-request.ts](memory-prepare-request.ts) — Prepare signed requests for one
  Memory operation in a specific generation and turn
- [memory-prepare-request.types.ts](memory-prepare-request.types.ts) — Describe the claims and
  services used before private notes are loaded

[Verification](../README.robot.md#verification)
