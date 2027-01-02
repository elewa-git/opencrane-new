# Tool catalogue rows

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Tool projections](../README.md) › Tool catalogue rows

**Reviewing your organisation's tools**

Read the saved server → **Prepare its source and status** → Show the register entry

## What this is

Administrators need to recognise each tool server and see what last happened to it. The
saved record may also hold a private address or a tool list from an earlier review. This
package picks out a smaller set of details that the register can show.

## Where it fits

Main checks the saved policy, counts the eligible tools and places the prepared source and
status in the register entry.

In [Tool projections](../README.md), [PostgreSQL](../../database/src/pg.ts)
returns a row for each server. [Main](../register/src/register-entries.logic.ts)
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

### Business logic

```mermaid
flowchart TD
  decision{"Was listing the server's tools refused?"} -->|Yes| yesPath["Explain the refusal"]
  decision -->|No| noPath["Show the last change"]
```

- The source appears as a catalogue reference, a remote host or a shortened image
  fingerprint.
- A server's own name and version are used when it supplies them.
- The status explains why listing a server's tools was refused, or shows the last change
  with its time in UTC.
- Older rows stay readable when tool modes or policy fields are missing.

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
nice -n 10 npx vitest run --maxWorkers=1 libs/projections/tools/register/test/mcp-evidence.test.ts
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
- [Register checks](../register/test/mcp-evidence.test.ts) exercise older records and replay.
