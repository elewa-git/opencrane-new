# Linking source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Personal ChatGPT plans](../../README.md) › [Personal plan linking and replies](../README.md) › Linking source

Start with the link implementation to follow a member's connection from sign-in to status, then
read the reply handling.

## Main files

- [models](models/README.md) — Describes the latest result of a member's plan
- [link.ts](link.ts) — Manage sign-in attempts, connection status and grant files
- [link.types.ts](link.types.ts) — Define the plan operations and grant results shared with
  callers
- [responses.ts](responses.ts) — Send one request on a personal plan and return its checked
  reply
- [completed-reply.infra.ts](completed-reply.infra.ts) — Keep a streamed reply private until it is complete
- [offered-calls.logic.ts](offered-calls.logic.ts) — Refuse tools that were not offered to the model
- [usage-refusal.infra.ts](usage-refusal.infra.ts) — Explain why OpenAI refused a request
- [plan-results.logic.ts](plan-results.logic.ts) — Remember whether each member's plan has answered
- [responses.types.ts](responses.types.ts) — Define the approval, deadline and receipt details
  for a personal reply

[Verification](../README.robot.md#verification)
