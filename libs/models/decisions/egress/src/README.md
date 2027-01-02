# Web access source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model decision support](../../README.md) › [Outbound web access checks](../README.md) › Web access source

Start with the access check, because it decides whether a turn may use a web connection.

## Main files

- [models](models/README.md) — Describes the facts shared by the checks on one connection
- [egress-capability.ts](egress-capability.ts) — Tie a web pass to its destination and route
  requests
- [egress-turn.logic.ts](egress-turn.logic.ts) — Decide whether the saved turn may use the web
- [egress-admission.ts](egress-admission.ts) — Check access and spending, then allow one
  connection
- [egress-rules.procedure-step.ts](egress-rules.procedure-step.ts) — Check the member, their team and the approved websites
- [egress-history.ts](egress-history.ts) — Read new access history for one permit

[Verification](../README.robot.md#verification)
