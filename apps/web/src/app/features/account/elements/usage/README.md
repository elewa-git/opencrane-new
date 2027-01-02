# ChatGPT plan usage

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Personal settings](../../README.md) › [Personal account controls](../README.md) › ChatGPT plan usage

**Using a personal ChatGPT plan**

Link a ChatGPT account → **Check what remains** → Choose when to continue

Someone halfway through a task may need to know whether their ChatGPT plan has room for
more. This display shows the percentage left in each reported window, the reset time in
their local time zone and any manual resets.

## What it is responsible for

Describe the provider’s windows, remaining limits and any manual resets.
A missing reading cannot establish the member’s available quota.

## Main files

The [display](plan-usage.component.ts) formats percentages and times.
The [template](plan-usage.component.html) gives each window its own label.

## How it connects

Account and private chat show the same figures, so a member sees consistent limits in both
places.

The [plan expiry check](../../../../../../state/account/plan/current-plan-usage.ts)
removes expired readings first. The [connection card](../connection/README.md)
supplies the current values on the account page.

### Business logic

- Each window has its own label because a plan can report more than one limit.
- Expired readings are removed, even when a window closes while the page is open.
- A missing reading says nothing about how much quota the member has left.

## How to run or test it

Run the [control tests](../README.md#how-to-run-or-test-it). Check the
[expiry test](../connection/chatgpt-connection.component.spec.ts) for a window
that closes while the page is open.
