# MCP fixture helpers

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [Models MCP Test Fixtures](../README.md) › MCP fixture helpers

Orphaned replay grandchildren, mismatched signed turns and bypassed TLS hostname checks can
undermine MCP dispatch and remote discovery tests.

## Main files

- [mcp-dispatch-fixture.ts](mcp-dispatch-fixture.ts) — Prepare MCP dispatch harnesses, approval
  permits, restoration flows and matching signed turns
- [projection-replay.ts](projection-replay.ts) — Run projection replay as a directly owned
  child process for clean deadline teardown
- [remote-mcp.ts](remote-mcp.ts) — Provide a locally signed TLS test endpoint that preserves
  production lookup and hostname checks

- [`codex-0.159.2-tools-call.json`](codex-0.159.2-tools-call.json) supplies the tool request used by the dispatch and delegation tests.
- [`codex-0.159.2-follow-up.json`](codex-0.159.2-follow-up.json) supplies the later request used by the gateway tests.

Keep the original request structure with its client version. When the client changes, check the
tool request and the follow-up together so the tests still cover the same exchange.

[Verification](../README.robot.md#verification)
