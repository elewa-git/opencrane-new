# AI usage in an assistant chat

Show the limit that applies to the current chat and the member's choices when it runs out.

## What it is responsible for

Show organisation spending or the member’s ChatGPT allowance. Open the details
on request. Keep a recovered draft unsent when a member switches payment source.

## Main files

- [Usage toggle](usage-toggle.component.ts) opens the details and displays the current limit.
- [Usage recovery](usage-recovery.component.ts) offers available resets and a change of plan.

## How it connects

The [workspace](../workspace.component.ts) supplies the session status. The
[usage state](../../../../../../state/conversations/usage/ai-usage.ts) checks the
allowance and keeps the selected plan. The account components display the details.

## How to run or test it

Run the [usage checks](ai-usage.spec.ts) for a personal limit, a change in consent
and an organisation with no spending allowance left.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/workspace/usage/**/*.spec.ts'
```
