# Tool catalogue

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Tool requests](../README.md) › Tool catalogue

**Adding a tool to the catalogue**

Discover the tool → **Review and publish it** → Offer it to members

Finding a tool is only the start of making it available. These tests check the provider's
description, the review and the publication before members can use it. A failure could mean
that a tool enters the catalogue with the wrong price or permissions, or that an error
reveals unsafe detail.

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

The tests send requests to the integration routes with prepared sessions, grants and local
tool replies, then inspect what is published or refused.

[Integration routes](../../../src/integrations/README.md) handle the requests. The tests
supply sessions, grants and local tool responses.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/catalogue
```
