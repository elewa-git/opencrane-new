# Tool definition checks

Check one saved definition while retaining the JSON an admin may need to inspect.

## What it is responsible for

Distinguish a missing properties list from an invalid field in that list.
Keep additional JSON fields in the checked value.

## Main files

- [`tool-definition.ts`](tool-definition.ts) checks the definition and its input fields.
- [`tool-definition.types.ts`](tool-definition.types.ts) derives the corresponding types.

## How it connects

The [Web comparison](../../../../../apps/web/state/tools/comparison/tool-changes.ts) uses
these checks and types. Zod validates the JSON in the browser.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-definitions` at the root.
