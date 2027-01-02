# Request, spending and decision helpers

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [Model Request and Decision Fixtures](../README.md) › Request, spending and decision helpers

Focused local doubles expose broken stream framing, missed spending deadlines and port-reuse
regressions during isolated runs. Saved events and a checked turn support tests of private chat,
account linking and plan confirmation without a listener.

## Main files

- [model-request.ts](model-request.ts) — Send signed model requests to a local stub and read
  ordered client event frames
- [spending.ts](spending.ts) — Run signed spending updates through an isolated single-writer
  harness with access deadlines
- [test-decision.ts](test-decision.ts) — Bind the decision handler to disposable or reusable
  local ports for dispatch and restart tests
- [model-admission.ts](model-admission.ts) — Provide member, team and computer setup with saved
  event history for model admission tests
- [private-chat.ts](private-chat.ts) — Provide an in-memory private chat with account linking,
  plan confirmation and policy checks

[Verification](../README.robot.md#verification)
