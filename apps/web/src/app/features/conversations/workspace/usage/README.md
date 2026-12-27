# AI usage in an assistant chat

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Conversations](../../README.md) › [Assistant workspace](../README.md) › AI usage in an assistant chat

**Paying for assistant replies**

Reach a usage limit → **Review the available choices** → Send the recovered draft

A chat can stop when an organisation's spending allowance or a member's ChatGPT allowance
runs out. This part of the workspace shows which limit applies and what the member can do
about it.

## What it is responsible for

Show organisation spending or the member’s ChatGPT allowance. Open the details
on request. Keep a recovered draft unsent when a member switches payment source.

## Main files

- [Usage toggle](usage-toggle.component.ts) opens the details and displays the current limit.
- [Usage recovery](usage-recovery.component.ts) offers available resets and a change of plan.

## How it connects

The workspace supplies the session status, while the usage state checks the allowance and
remembers the selected plan.

The [workspace](../workspace.component.ts) supplies the session status. The
[usage state](../../../../../../state/conversations/usage/ai-usage.ts) checks the
allowance and keeps the selected plan. The account components display the details.

### Business logic

```mermaid
flowchart TD
  decision{"Has a limit been reached?"} -->|Yes| yesPath["Show the available choices"]
  decision -->|No| noPath["Keep usage details available"]
```

- Members can open the usage details whenever they want to see them.
- When the allowance runs out, the screen offers any available resets and a change of plan.
- Switching the payment source leaves a recovered draft unsent, so the member decides when
  to send it.

## How to run or test it

Run the [usage checks](ai-usage.spec.ts) for a personal limit, a change in consent
and an organisation with no spending allowance left.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/workspace/usage/**/*.spec.ts'
```
