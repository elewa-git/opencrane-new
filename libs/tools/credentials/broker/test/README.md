# Credential delivery checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Personal credential delivery](../README.md) › Credential delivery checks


A failure here could send a credential twice or after the member has lost access.

## Main files

- [credential-broker.test.ts](credential-broker.test.ts) — Check a stale account, lost access,
  a single delivery and safe refusals

The [personal MCP suite](../../../../../tests/integration/models/personal-mcp/README.md) covers the
same path with real services.

[Technical guide](../README.robot.md)
