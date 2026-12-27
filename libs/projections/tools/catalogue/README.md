# Tool catalogue rows

## What this is

Describe the saved tool catalogue rows used by the organisation register.
A saved row can contain a private address or a tool list from an earlier
review. The register needs a smaller set of details for administrators.

## Where it fits

In [Tool projections](../README.md), [PostgreSQL](../../main/src/pg.ts)
returns a row for each server. [Main](../../main/src/mcp-catalogue.ts)
checks the saved policy before preparing a
[register entry](../../../protocol/tools/register/README.md).
This package opens no database or network connection.

```mermaid
flowchart LR
  db["PostgreSQL"] -->|saved server and tool choices| query["Main reader"]
  query -.->|type of each result| row["Catalogue row"]
  row -.->|server source| source["Registration records"]
  row -.->|saved tool modes| policy["Protocol"]
  query -->|checked entries| register["Organisation register"]
```

## What it is responsible for

- Name the columns that identify a tool server and its source.
- Describe the stored publication status, refusal and time of the last change.
- Keep older rows with missing tool modes or policy fields readable.

## Processes it handles

After replay the reader joins a server with its saved tool modes. It
checks the stored policy, selects the details it can show, then builds
the register entry. A saved row alone cannot authorise a tool call.

## How to run or test it

Run these checks from the repository root. The replay cases use the
[local event and database fixtures](../../main/README.md#how-to-run-or-test-it).

```sh
nice -n 10 npm run typecheck -w @opencrane/projections-tools-catalogue
nice -n 10 npx vitest run --maxWorkers=1 libs/projections/main/test/mcp-evidence.test.ts
```

Read a saved identifier without exposing the full row.

```ts
import type { McpCatalogueRow } from '@opencrane/projections-tools-catalogue/types';

function savedServerId(row: McpCatalogueRow)
{
  return row.server_id;
}
```

## Where to read more

- [Source](src/README.md) describes each input.
- [Row contract](README.robot.md) lists the fields and how readers use them.
- [Register checks](../../main/test/mcp-evidence.test.ts) exercise older records and replay.
