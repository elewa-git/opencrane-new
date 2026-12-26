# Budget editor and spending fixtures

Check what administrators see after a payment group changes.

## What it is responsible for

Set up paid calls and compare their costs with the recorded outcomes.
Show a stale payment group for the first save and check the draft survives
the refusal. The second save must use the corrected group.

## Main files

[Spending checks](spending-journey.ts) verify the saved amounts, the response
shown in the editor and the controls at desktop and mobile widths.

## How it connects

[The integration tests](../../integrations.test.ts) run the browser against
Server. The fixture replaces one directory reply and sends both budget saves
to the budget service.

## How to run or test it

With Chromium and the Server test services available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/integrations.test.ts
```
