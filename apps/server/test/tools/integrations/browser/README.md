# Organisation settings in Chromium

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Tool requests](../../README.md) › [Integration access and changes](../README.md) › Organisation settings in Chromium

**Managing tools and spending limits**

Sign in as an administrator → **Change a tool or budget setting** → Refresh and check the saved result

Administrators review tools and set spending limits in the browser, sometimes on a narrow
screen or using only a keyboard. These tests follow that work in Chromium, including a lost
reply and a permission service that stops responding. A failure could mean that a saved
change seems to vanish or that a control is difficult to use.

## What it is responsible for

Keep a saved change visible across refreshes and a lost reply. Check keyboard
navigation, control sizes, narrow screens and what the page shows when the
service that checks permissions stops responding.

## Main files

[The browser journey](browser.test.ts) starts the Angular development proxy
on an available local port. It signs in the administrator, checks the page
and closes Chromium and the proxy.

## How it connects

The browser journey sends changes from Web to a test Server, and the budget checks inspect
each save and the amount displayed afterwards.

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
