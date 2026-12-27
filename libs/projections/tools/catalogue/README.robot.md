# Saved catalogue row contract

## Storage

Import `McpCatalogueRow` from `@opencrane/projections-tools-catalogue/types`.
[PostgreSQL](../../main/src/pg.ts) joins saved catalogue rows with the
current tool modes. [Main](../../main/src/mcp-catalogue.ts) owns the
queries, replay, policy checks and tool counts.

## Optional fields

Discovery can leave `server_name`, `server_version` or `tool_count` empty.
A row can lack `rejection_reason` or `policy`. The caller checks stored
policy JSON with [the tool policy schema](../../../protocol/main/src/integrations.ts)
before using any saved permissions. The saved mode rows are a fallback
when the policy lacks a tool list.

## Data shared with the browser

The [register contract](../../../protocol/tools/register/README.robot.md)
defines the response. Keep the stored locator and policy private. A tool
server outside the installation can include a path and query in its URL.
