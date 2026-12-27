# Model selection

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Models](../../README.md) › [Model and tool access](../README.md) › Model selection

**Answering a member's message**

Identify the chat task → **Choose its model** → Check permission to send

Different chat tasks can use different models, prices and request limits. This step finds
the model for a turn before the assistant starts work, using the task's built-in choice or
an administrator's saved settings.

## What it is responsible for

Keep the task's built-in choice separate from an admin's saved provider
settings. Preserve a saved pause when the installation repeats its setup.

## Main files

- [Pricing](../../../pricing/README.md) keeps the model list, prices and token charges in one place.
- [routing.ts](../../../routing/src/routing.ts) supplies the built-in model and request limits for a task.
- [Providers](providers/README.md) explains how an admin picks a model or reviews a replacement.

## How it connects

Server uses the task's built-in choice when the turn has no model assigned. Separate
provider checks decide which saved settings can apply.

The [server](../../../../../apps/server/src/chat/credentials/turn-credentials.ts) uses the task
choice when the turn has no model binding. [Provider admission](../admission/providers/README.md)
checks which saved settings can apply. A choice alone grants no permission to send.

[Budget settlement](../budgets/settlement/README.md) checks receipts against
the tariff recorded for the call. A retired model can still have an unpaid receipt.

### Business logic

```mermaid
flowchart TD
  decision{"Does the turn have an assigned model?"} -->|Yes| yesPath["Check the saved settings"]
  decision -->|No| noPath["Use the task's built-in choice"]
```

- Choosing a model grants no permission to send a request.
- A saved pause remains in place when the installation repeats its setup.
- Prices for retired models are kept because an earlier call may still have an unpaid
  receipt.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/routing/test/routing.test.ts` from the repository
root. The test checks the task choices without contacting a provider.
Run `nice -n 10 npx vitest run libs/models/pricing/test/pricing.test.ts` to check
the two price tiers, cached input and charges for writing to the cache.
