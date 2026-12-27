# Saved catalogue columns

The register combines the saved server with its most recent tool choices.

## What it is responsible for

Describe the data returned for a single server, including older rows.

## Main files

[McpCatalogueRow](mcp-catalogue.types.ts) names the saved server and policy fields.

[Source labels](source.ts) show the registered host or image and use the
server name and version when available. [Status labels](status.ts) explain a
saved change or a refusal to list tools.

## How it connects

The [database reader](../../../main/src/pg.ts) and
[register](../../../main/src/mcp-catalogue.ts) use the same row type.

## How to run or test it

Run the [catalogue checks](../README.md#how-to-run-or-test-it).
