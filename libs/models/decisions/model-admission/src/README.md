# Payer and step checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model decision support](../../README.md) › [Requester, payer and plan checks](../README.md) › Payer and step checks

Start with the decision context, where the requester, payer and model choice are checked
together.

## Main files

- [models](models/README.md) — Describes what a turn asks to use
- [decision-identity.schema.ts](decision-identity.schema.ts) — Read the computer and turn from verified
  credentials
- [decision-context.ts](decision-context.ts) — Check the requester, assistant and payer behind a
  turn
- [model-admission.procedure.ts](model-admission.procedure.ts) — Decide whether the organisation or the member's own
  plan pays
- [saved-plan.logic.ts](saved-plan.logic.ts) — Find the plan that a member chose when they sent the message
- [personal-tool-activity.procedure.ts](personal-tool-activity.procedure.ts) — Recheck a personal plan on every tool
  call
- [steps.ts](steps.ts) — Match each personal plan step to the request and tool results before it

[Verification](../README.robot.md#verification)
