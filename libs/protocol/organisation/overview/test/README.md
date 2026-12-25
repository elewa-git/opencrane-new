# Organisation overview examples

Show when a malformed field should hide a link and when it should reject a page.

## What it is responsible for

Check the cursor, viewer, menu permissions, task descriptions and source names.

## Main files

[Overview examples](overview.test.ts) use independent pages with missing or invalid fields.

## How it connects

Vitest exercises the [reply check](../src/overview.ts) without starting Server or a browser.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/organisation/overview/test` at the root.
