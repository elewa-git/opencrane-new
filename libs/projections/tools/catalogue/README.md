# Tool catalogue rows

## What this is

Show the source and last recorded status of a tool server in the organisation register.
A saved row can contain a private address or a tool list from an earlier
review. The register needs a smaller set of details for administrators.

## Where it fits

In [Tool projections](../README.md), [PostgreSQL](../../main/src/pg.ts)
returns a row for each server. [Main](../../main/src/mcp-catalogue.ts)
checks the saved policy and counts eligible tools. The catalogue
formats the source and status for the
[register entry](../../../protocol/tools/register/README.md).
This package opens no database or network connection.

```mermaid
flowchart LR
  db["PostgreSQL"] -->|saved server and tool choices| query["Main reader"]
  query -->|saved details| row["Tool catalogue"]
  row -.->|source and refusal names| source["Registration and connection records"]
  row -.->|status names| policy["Protocol"]
  row -->|source and status| query
  query -->|checked entries| register["Organisation register"]
```

## What it is responsible for

- Show the catalogue reference, remote host or short image digest.
- Use the server's own name and version when supplied.
- Explain a discovery refusal or show the last change and its time in UTC.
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
nice -n 10 npx vitest run --maxWorkers=1 libs/projections/tools/catalogue/test
nice -n 10 npx vitest run --maxWorkers=1 libs/projections/main/test/mcp-evidence.test.ts
```

Show a source label without including the private locator.

```ts
import { catalogueSource } from '@opencrane/projections-tools-catalogue/source';
import type { McpCatalogueRow } from '@opencrane/projections-tools-catalogue/types';

function sourceLabel(row: McpCatalogueRow)
{
  return catalogueSource(row).detail;
}
```

## Where to read more

- [Source](src/README.md) describes each input.
- [Examples](test/README.md) check label and refusal details without a database.
- [Row contract](README.robot.md) lists the fields and how readers use them.
- [Register checks](../../main/test/mcp-evidence.test.ts) exercise older records and replay.
