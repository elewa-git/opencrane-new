# Personal ChatGPT connection

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Personal settings](../../README.md) › [Personal account controls](../README.md) › Personal ChatGPT connection

**Using a personal ChatGPT plan**

Open Account or Spending → **Link or disconnect ChatGPT** → Check remaining plan limits

A member who already has a ChatGPT subscription may want to use it with OpenCrane, or stop
using it later. This card checks the current link and offers the action that fits.

## What it is responsible for

Offer consent or disconnection according to the latest reply.
Tell the page when the member needs to sign in again.

## Main files

The [card](chatgpt-connection.component.ts) opens the checked sign-in address.
The [template](chatgpt-connection.component.html) asks for confirmation
before removing a link.

## How it connects

Account and Spending both show this card, and the usage display then explains the limits
reported for a linked account.

The [plan store](../../../../../../state/account/plan/README.md) checks the
result with Server. The [usage display](../usage/README.md) explains the
limits reported for a linked account.

### Business logic

```mermaid
flowchart TD
  decision{"Is ChatGPT already linked?"} -->|Yes| yesPath["Offer to disconnect"]
  decision -->|No| noPath["Offer consent to link"]
```

- The latest reply decides whether the card offers consent or disconnection.
- Removing a link needs confirmation first.
- If the member's sign-in is no longer accepted, the page is told that they need to sign in
  again.

## How to run or test it

Run the [control tests](../README.md#how-to-run-or-test-it). The
[connection tests](chatgpt-connection.component.spec.ts) cover consent,
late replies and accounts that can no longer be opened.
