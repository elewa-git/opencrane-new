# Identity verification and leak prevention

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Tools and accounts](../../../../README.md) › [Tool accounts](../../../README.md) › [OAuth Tool Accounts](../../README.md) › [OAuth Identity Verification](../README.md) › Identity verification and leak prevention

Coverage here confirms that offline signature checks enforce application bindings, leave
incomplete attempts unconfirmed and block secrets from public account fields.

## Main files

- [oauth-identity.test.ts](oauth-identity.test.ts) — Verify offline signature checks,
  authorised party rules, unconfirmed legacy attempts, safe error hiding and rejection of
  credential or refresh material in public fields

[Verification](../README.robot.md#verification)
