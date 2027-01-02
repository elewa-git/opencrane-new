# Saved catalogue row contract

## Storage

Import `McpCatalogueRow` from `@opencrane/projections-tools-catalogue/types`.
[PostgreSQL](../../database/src/pg.ts) joins saved catalogue rows with the
current tool modes. [Main](../register/src/mcp-catalogue.ts) owns the
queries, replay, policy checks and tool counts.

## Optional fields

Discovery can leave `server_name`, `server_version` or `tool_count` empty.
A row can lack `rejection_reason` or `policy`. The caller checks stored
policy JSON with [the tool policy schema](../../../protocol/tools/policy/src/integrations.ts)
before using any saved permissions. The saved mode rows are a fallback
when the policy lacks a tool list.

## Stage and refusal

[CatalogueStage](src/status.ts) names the stages Main writes to the live and
replay tables. The register checks current policy before using a saved stage.
A rejected remote server shows Needs input for `discovery_sign_in` or the older
`connection_required`, and Access denied for `discovery_denied`. Other reasons
use the general rejection message. An unfamiliar lifecycle returns the
`unknown` status, labelled Outcome unknown. Publication and withdrawal times
use UTC. Main checks current policy and the discovery dates. It requests
the Unavailable label when a server has no fresh catalogue check but
the saved result would otherwise suggest a usable tool list.

## Data shared with the browser

The [register contract](../../../protocol/tools/register/README.robot.md)
defines the response. Keep the stored locator and policy private. A tool
server outside the installation can include a path and query in its URL.
The [source label](src/source.ts) shows a catalogue reference first. For a
direct registration it returns the host and port or the image and first 12
digest characters. A hosted server without a version also uses the short
digest in the version label.
