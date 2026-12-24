# Discovery and inspection

Use the [four schemas](src/discovery.ts) through `@opencrane/events-tools-catalogue`.

## Discovery

`mcpServerDiscoveredDataSchema` checks a server id, count and schema digest.
The optional accepted and rejected lists have at most 1,000 entries each.
A saved definition has at most 32,768 characters. Raw discovery data has at
most 65,536. A reviewed tool can describe one to twenty named arguments.
When a price is present, only zero cents is accepted.

## Time and identity

Discovery accepts two dates or neither. The interval from inspection to
expiry is between zero and 300,000 milliseconds inclusive.
`mcpCatalogueCheckedDataSchema` distinguishes an unchanged result from a
failed inspection with a short reason. `mcpHostedRunSchema` identifies the
image, platform, Pod and workload generation. `mcpHostedStartObservedSchema`
adds the server and admission expiry.

## Verification

[Event Store](../../../event-store/main/src/contract.ts) checks the catalogue
contents as part of the write. Checking the shape alone cannot verify a tool
revision, authenticate the server or grant permission to dispatch a tool.
