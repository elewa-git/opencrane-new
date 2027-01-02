# Models MCP Test Fixtures

[Models MCP Test Fixtures](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-mcp-fixture/dispatch` | [test/mcp-dispatch-fixture.ts](test/mcp-dispatch-fixture.ts) |
| `@opencrane/models-mcp-fixture/replay` | [test/projection-replay.ts](test/projection-replay.ts) |
| `@opencrane/models-mcp-fixture/remote` | [test/remote-mcp.ts](test/remote-mcp.ts) |
| `@opencrane/models-mcp-fixture/tools-call.json` | [test/codex-0.159.2-tools-call.json](test/codex-0.159.2-tools-call.json) |
| `@opencrane/models-mcp-fixture/follow-up.json` | [test/codex-0.159.2-follow-up.json](test/codex-0.159.2-follow-up.json) |

## Contract

- `publishedFixture`, `selectedPersonalFixture`, `grantToolApproval`, `approvalPermit` and
  restoration helpers replace the fixture turn so signed threads match captured bytes during
  dispatch tests.
- `projectionReplay` manages direct child execution for rebuild tests, and `remoteFixture`
  supports local test suites and the dev-stack MCP journey with no production callers.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/fixtures/models-mcp
```
