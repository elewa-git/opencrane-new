# Saved catalogue columns

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Tool projections](../../README.md) › [Tool catalogue rows](../README.md) › Saved catalogue columns

**Reviewing your organisation's tools**

Load a saved server → **Turn its details into labels** → Fill in the register

An administrator reading the register needs clear labels for where a server comes from and
what last happened to it. Those labels are prepared from the details saved for one server,
including records saved in an older form.

## What it is responsible for

Describe the data returned for a single server, including older rows.

## Main files

[McpCatalogueRow](mcp-catalogue.types.ts) names the saved server and policy fields.

[Source labels](source.ts) show the registered host or image and use the
server name and version when available. [Status labels](status.ts) explain a
saved change or a refusal to list tools.

## How it connects

The database reader and the register use the same description of a saved row, so they agree
on which details it can hold.

The [database reader](../../../database/src/pg.ts) and
[register](../../register/src/mcp-catalogue.ts) use the same row type.

### Business logic

- Source labels show the registered host or image, with the server's name and version when
  available.

## How to run or test it

Run the [catalogue checks](../README.md#how-to-run-or-test-it).
