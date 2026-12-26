# Installation checks

Check search terms before Server sends them outside the organisation and
replies before Web updates an installation.

## What it is responsible for

Keep search results, registration references and the discovered list of
tools separate. Retain the fallback for older tools without a saved definition.

## Main files

[`registry-query.ts`](registry-query.ts) accepts one search term.
[`tool-installation.ts`](tool-installation.ts) checks the replies and supplies
the defaults used for older lists. [`tool-installation.types.ts`](tool-installation.types.ts)
derives the fields Web displays from the same checks.

## How it connects

[Server](../../../../../apps/server/src/integrations/registry-search.ts)
checks the search term before contacting the registry.
[Web](../../../../../apps/web/state/tools/installation/README.md) uses the Zod checks
after reading the HTTP reply. The stores choose when to ask again.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-installation` at the root.
