# ChatGPT plan usage

Account and private chat show the same remaining percentages and local
reset times for the member’s ChatGPT plan.

## What it is responsible for

Describe the provider’s windows, remaining limits and any manual resets.
A missing reading cannot establish the member’s available quota.

## Main files

The [display](plan-usage.component.ts) formats percentages and times.
The [template](plan-usage.component.html) gives each window its own label.

## How it connects

The [plan expiry check](../../../../../../state/account/plan/current-plan-usage.ts)
removes expired readings first. The [connection card](../connection/README.md)
supplies the current values on the account page.

## How to run or test it

Run the [control tests](../README.md#how-to-run-or-test-it). Check the
[expiry test](../connection/chatgpt-connection.component.spec.ts) for a window
that closes while the page is open.
