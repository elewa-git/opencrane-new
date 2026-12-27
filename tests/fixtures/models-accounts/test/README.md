# Account connection setup helpers

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [Model Account Connection Fixtures](../README.md) › Account connection setup helpers

These modules address the risk of overlooked grant leaks and mid-flight consent changes across
Models and server suites.

## Main files

- [connection-publication.ts](connection-publication.ts) — Publish reviewed MCP endpoints and
  replacement observations to the test event store
- [connection-release.ts](connection-release.ts) — Seed assistant examples, release digests and
  direct grant revocations for release checks
- [consent-waits.ts](consent-waits.ts) — List mid-flight access changes that must halt waiting
  private consent requests
- [oauth-selection.ts](oauth-selection.ts) — Configure saved personal and OAuth account choices
  for connection and routine suites

[Verification](../README.robot.md#verification)
