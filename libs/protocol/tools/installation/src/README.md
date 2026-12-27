# Installation checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Tool installation](../README.md) › Installation checks

**Adding a tool server to an organisation**

Enter a search term → **Check the search and replies** → Update the installation page

A search for a tool server leaves the organisation, so its wording needs checking first. The
replies also need checking before Web updates what the admin sees. These checks cover both
directions, but they do not contact the registry themselves.

## What it is responsible for

Keep search results, registration references and the discovered list of
tools separate. Retain the fallback for older tools without a saved definition.

## Main files

[`registry-query.ts`](registry-query.ts) accepts one search term.
[`tool-installation.ts`](tool-installation.ts) checks the replies and supplies
the defaults used for older lists. [`tool-installation.types.ts`](tool-installation.types.ts)
derives the fields Web displays from the same checks.

## How it connects

Server uses the search check before contacting the registry, while Web checks each reply and
its stores decide when to ask again.

[Server](../../../../../apps/server/src/integrations/registry-search.ts)
checks the search term before contacting the registry.
[Web](../../../../../apps/web/state/tools/installation/README.md) uses the Zod checks
after reading the HTTP reply. The stores choose when to ask again.

### Business logic

- Search results, registration references and discovered tools remain separate.
- Older tools without a saved definition still appear through a fallback.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-installation` at the root.
