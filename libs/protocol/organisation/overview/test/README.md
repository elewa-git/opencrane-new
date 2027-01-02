# Organisation overview examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Organisation messages](../../README.md) › [Organisation overview replies](../README.md) › Organisation overview examples

**Running an organisation**

Prepare a faulty page → **Check how it is handled** → Correct any wrong outcome

Some faults in an overview page should hide a single link, while others make the whole page
unreliable. These examples remove or damage one field at a time to show which outcome
applies. A failure could mean that someone sees a link they should not have, or loses a
whole page over a small fault.

## What it is responsible for

Check the cursor, viewer, menu permissions, task descriptions and source names.

## Main files

[Overview examples](overview.test.ts) use independent pages with missing or invalid fields.

## How it connects

Contributors run these examples after changing the overview checks, with no server or
browser needed.

Vitest exercises the [reply check](../src/overview.ts) without starting Server or a browser.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/organisation/overview/test` at the root.
