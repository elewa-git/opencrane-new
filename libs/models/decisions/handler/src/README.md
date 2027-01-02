# Decision handler

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model decision support](../../README.md) › [Model and tool permission checks](../README.md) › Decision handler

Start with `decision.ts` for the order of the checks and how a refusal is reported. Every request
passes through turn verification and call preparation. It then goes to the decision for a model, a
tool or Memory.

## Main files

- [decision.ts](decision.ts) — Take each request through its checks and report a refusal safely
- [decision-internal.ts](decision-internal.ts) — Return public keys and check the exact provider
  operation before a credential is released
- [pending-request.infra.ts](pending-request.infra.ts) — Hold one request with its start time, audit record
  and progress
- [turn-verification.procedure-step.ts](turn-verification.procedure-step.ts) — Check who is asking and which turn they are in
- [call-preparation.procedure-step.ts](call-preparation.procedure-step.ts) — Gather private context and open the shared access
  check
- [model-decision.procedure-step.ts](model-decision.procedure-step.ts) — Decide on a request to an AI model
- [tool-decision.procedure-step.ts](tool-decision.procedure-step.ts) — Decide on a call to a connected tool
- [memory-decision.procedure-step.ts](memory-decision.procedure-step.ts) — Decide on a call to the Memory server
- [permit-reply.infra.ts](permit-reply.infra.ts) — Hand over an approved call or mark a refused one
- [models](models/README.md) — Describe the data these files pass around

[Verification](../README.robot.md#verification)
