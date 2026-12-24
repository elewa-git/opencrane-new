# Installation reply checks

Check what the browser receives when an admin adds a tool server.

## What it is responsible for

Keep search results, registration references and the discovered list of
tools separate. Retain the fallback for older tools without a saved definition.

## Main files

[`tool-installation.ts`](tool-installation.ts) checks the replies and supplies
the defaults used for older lists. [`tool-installation.types.ts`](tool-installation.types.ts)
derives the fields Web displays from the same checks.

## How it connects

[Web](../../../../../apps/web/state/tools/installation/README.md) uses the Zod checks
after reading the HTTP reply. The stores choose when to ask again.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-installation` at the root.
