# Stale reviews and late sends

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Tool publication and call timing checks](../README.md) › Stale reviews and late sends

Overlapping discovery, cancellation and slow connections can outlast the approval they began
with.

## Main files

- [mcp-catalogue-publication.test.ts](mcp-catalogue-publication.test.ts) — Check review
  deadlines and publication during overlapping catalogue changes
- [mcp-personal-deadline.test.ts](mcp-personal-deadline.test.ts) — Check cancellation,
  permission expiry and reply timeouts around a personal HTTPS send

[Verification](../README.robot.md#verification)
