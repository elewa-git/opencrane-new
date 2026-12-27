# Tool catalogue

Exercise the checks between a discovery response and a published tool.

## What it is responsible for

Check discovery replies, publication and safe errors before members can use a tool.

## Main files

- [Tool review](review/README.md) checks prices and permissions before a call can leave the gateway.
- [Installer checks](installation/README.md) cover startup credentials and monitoring after publication.
- [Catalogue agent examples](../../../../../libs/agents/catalogue/test/README.md) cover each page.
- [mcp-discovery.test.ts](mcp-discovery.test.ts)
- [registry-search.test.ts](registry-search.test.ts)
- [integration-publication.test.ts](integration-publication.test.ts)
- [integration-refusals.test.ts](integration-refusals.test.ts)

## How it connects

[Integration routes](../../../src/integrations/README.md) handle the requests. The tests
supply sessions, grants and local tool responses.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/catalogue
```
