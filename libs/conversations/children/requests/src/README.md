# Request stages, failures and root allowance

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Conversations](../../../README.md) › [Side conversations](../../README.md) › [Side conversation requests and activation](../README.md) › Request stages, failures and root allowance

Start with the core request workflow to follow previews, creation, first input and retries
before reading activation, failure tracking and root allocation.

## Main files

- [child-requests.ts](child-requests.ts) — Previews a request, saves it and creates the side
  conversation
- [child-request-source.procedure-step.ts](child-request-source.procedure-step.ts) — Finds the parent message and checks who
  posted it
- [child-request-access.procedure-step.ts](child-request-access.procedure-step.ts) — Checks the assistant, the paying team and
  everyone invited
- [saved-child-request.logic.ts](saved-child-request.logic.ts) — Compares a repeated request with what was
  saved the first time
- [child-first-input.procedure-step.ts](child-first-input.procedure-step.ts) — Copies the parent message into the side
  conversation, once only
- [child-retry.procedure.ts](child-retry.procedure.ts) — Starts a new attempt after a recorded failure
- [child-activation.ts](child-activation.ts) — Confirms that every earlier step is saved and marks
  the conversation ready
- [child-failure.ts](child-failure.ts) — Records failed attempts and tells which one still blocks
  the request
- [child-root.ts](child-root.ts) — Reserves the spending allowance before the assistant starts
- [child-request-refusals.logic.ts](child-request-refusals.logic.ts) — Names the reasons a request can be
  turned down
- [child-requests.types.ts](child-requests.types.ts) — Describes the request, the allowance and
  the event saved at each step
- [models](models/README.md) — Describe the data these files pass around

[Verification](../README.robot.md#verification)
