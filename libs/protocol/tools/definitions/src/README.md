# Tool definition checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Saved tool definitions](../README.md) › Tool definition checks

**Reviewing a changed tool catalogue**

Read the saved definition → **Check its input fields** → Show the admin what changed

An admin reviewing a changed tool needs to see which inputs its saved definition describes.
These checks read one definition at a time and spot missing or invalid input details. Any
extra details are kept so the admin can still inspect them.

## What it is responsible for

Distinguish a missing properties list from an invalid field in that list.
Keep additional JSON fields in the checked value.

## Main files

- [`tool-definition.ts`](tool-definition.ts) checks the definition and its input fields.
- [`tool-definition.types.ts`](tool-definition.types.ts) derives the corresponding types.

## How it connects

The comparison page in Web runs these checks in the browser and uses the checked definition
to show what changed.

The [Web comparison](../../../../../apps/web/state/tools/comparison/tool-changes.ts) uses
these checks and types. Zod validates the JSON in the browser.

### Business logic

- A definition with no list of inputs is reported separately from one whose list contains an
  invalid field.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-definitions` at the root.
