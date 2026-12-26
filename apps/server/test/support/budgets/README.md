# Budget editor and spending fixtures

Check what administrators see after a payment group changes.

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

[The browser journey](../../tools/integrations/browser/browser.test.ts) runs Web against
Server. The fixture replaces one directory reply and sends both budget saves
to the budget service.

## How to run or test it

With Chromium and the Server test services available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/integrations/browser
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/administration
```
