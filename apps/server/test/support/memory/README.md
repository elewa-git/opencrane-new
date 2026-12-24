# Memory tool fixtures

Use [the catalogue](catalogue.ts) to give the [Memory gateway tests](../../memory-mcp.test.ts)
the same four reviewed tool definitions. The [Models test helpers](../../../../../libs/models/main/test/support/catalogue-evidence.ts)
calculate the revision of each definition. Each test still chooses who has access and what
the request should return.

Run `nice -n 10 npx vitest run apps/server/test/memory-mcp.test.ts` with the
[Server test services](../../README.md) available.
