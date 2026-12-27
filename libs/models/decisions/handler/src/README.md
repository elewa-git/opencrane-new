# Decision handler

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model decision support](../../README.md) › [Model and tool permission checks](../README.md) › Decision handler

Start with `decision.ts` for the order of the checks and how a refusal is reported. Every request
passes through turn verification and call preparation. It then goes to the decision for a model, a
tool or Memory.

## Main files

- [decision.ts](decision.ts) — Take each request through its checks and report a refusal safely
- [decision-internal.ts](decision-internal.ts) — Return public keys and check the exact provider
  operation before a credential is released
- [pending-request.ts](pending-request.ts) — Hold one request with its start time, audit record
  and progress
- [turn-verification.ts](turn-verification.ts) — Check who is asking and which turn they are in
- [call-preparation.ts](call-preparation.ts) — Gather private context and open the shared access
  check
- [model-decision.ts](model-decision.ts) — Decide on a request to an AI model
- [tool-decision.ts](tool-decision.ts) — Decide on a call to a connected tool
- [memory-decision.ts](memory-decision.ts) — Decide on a call to the Memory server
- [permit-reply.ts](permit-reply.ts) — Hand over an approved call or mark a refused one

[Verification](../README.robot.md#verification)
