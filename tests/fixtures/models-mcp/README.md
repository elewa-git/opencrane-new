# Models MCP Test Fixtures

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Models MCP Test Fixtures

**Setting up MCP dispatch harnesses, projection replay runners and local TLS stubs for tool execution and discovery tests**

MCP test suites or the local dev-stack journey request dispatch, replay or remote TLS setup → **Prepares signed turn fixtures, directly owned replay processes and local TLS endpoints** → Suites verify tool approvals, deadlines, projection rebuilds and remote hostname checks

MCP tests risk stranded replay processes after timeouts, mismatched signed threads and skipped
TLS verification when stubbing remote endpoints. Owning replay children directly and mapping
checked addresses to a locally signed TLS endpoint keeps production lookup and hostname checks
active.

## Where it fits

Models dispatch tests, agent gateway and server suites, and the local dev-stack MCP journey
script call these helpers. They receive dispatch and approval utilities, a managed replay
runner or a local TLS test endpoint.

### Business logic

- Projection replay spawns the replay child directly so test deadlines end it cleanly without
  leaving an npm grandchild running.
- Remote MCP fixtures map checked public addresses to a local TLS endpoint signed by the
  client's trusted certificate authority while keeping production lookup, hostname checks,
  headers and response reading.

[MCP fixture helpers](test/README.md) · [Technical guide](README.robot.md)
