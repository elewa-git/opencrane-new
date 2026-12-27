# Budget editor and spending fixtures

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Server test fixtures](../README.md) › Budget editor and spending fixtures

**Managing an organisation's spending**

Open the budget editor → **Correct a changed payment group** → Save the limit

An administrator may be editing a spending limit when the payment group behind it changes.
These helpers recreate that moment, along with paid calls whose costs are already known. A
failure could mean that the administrator lost a draft, saw the wrong charges or saved
against the old group, or that an altered limit was accepted.

## What it is responsible for

Set up paid calls and compare their costs with the recorded outcomes.
Show a stale payment group for the first save and check the draft survives
the refusal. The second save must use the corrected group.

## Main files

[Private calls](private-calls.ts) check which charges an administrator can
settle and in which order they appear.

[Spending checks](spending-journey.ts) verify the saved amounts, the response
shown in the editor and the controls at desktop and mobile widths.

[Limit edits](limit-edits.ts) check who can save a limit, replay the change and race two saves.
[Command checks](command-access.ts) send unsigned and altered limits to Agent Gateway.
Both requests must be refused before either can reach the budget writer.

## How it connects

Browser tests run the Web app against Server with one replaced directory reply, then send
both save attempts to the budget service.

[The browser journey](../../tools/integrations/browser/browser.test.ts) runs Web against
Server. The fixture replaces one directory reply and sends both budget saves
to the budget service.

## How to run or test it

With Chromium and the Server test services available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/integrations/browser
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/administration
```
