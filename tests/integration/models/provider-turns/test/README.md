# Turn binding tests

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Provider choice within a turn](../README.md) › Turn binding tests

These tests address the risk of a turn's provider or price changing between issuance, dispatch
and settlement.

## Main files

- [provider-turn-contract.test.ts](provider-turn-contract.test.ts) — Check recorded provider
  details, token contents, older records and route changes
- [provider-turn-guards.test.ts](provider-turn-guards.test.ts) — Check missing, malformed or
  altered provider choices before a managed call
- [provider-turn-replay.test.ts](provider-turn-replay.test.ts) — Check incomplete replay data
  and single settlement after redelivery or restart

[Verification](../README.robot.md#verification)
