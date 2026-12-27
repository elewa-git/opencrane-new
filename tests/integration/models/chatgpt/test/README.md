# Personal plan tests

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Personal ChatGPT plan links](../README.md) › Personal plan tests

These tests address the risk of a personal plan link outliving its owner's session, membership
or consent.

## Main files

- [chatgpt-link.test.ts](chatgpt-link.test.ts) — Check link verification, cancellation, expiry,
  identity changes and disconnection
- [personal-plan-route.test.ts](personal-plan-route.test.ts) — Check signed plan commands,
  membership changes and accepted reply shapes
- [chatgpt-renewal.test.ts](chatgpt-renewal.test.ts) — Check ChatGPT grant renewal preserves
  payer choice and rotations through timeouts, disconnects and membership loss
- [decision-payer.test.ts](decision-payer.test.ts) — Refuse mismatched requesters, malformed
  plan references and invalid teams before a payer is chosen

[Verification](../README.robot.md#verification)
