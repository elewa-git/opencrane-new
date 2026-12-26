# Organisation settings in Chromium

Exercise the Web settings that administrators use to review tools and change
spending limits.

## What it is responsible for

Keep a saved change visible across refreshes and a lost reply. Check keyboard
navigation, control sizes, narrow screens and what the page shows when the
service that checks permissions stops responding.

## Main files

[The browser journey](browser.test.ts) starts the Angular development proxy
on an available local port. It signs in the administrator, checks the page
and closes Chromium and the proxy.

## How it connects

[Server and its test services](../../../support/tools/administration/README.md)
handle requests from [Web](../../../../../web/README.md). The
[budget editor checks](../../../support/budgets/README.md) inspect each save
and the amount displayed afterwards. Install the Playwright Chromium browser
before running the test.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/integrations/browser
```
