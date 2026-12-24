# Starting an assistant chat

Help a member choose who receives a draft and decide how to pay for a personal chat.

## What it is responsible for

Offer starter messages only when setup permits. A selection fills the draft.
Only the member can send it. If welcome is incomplete, show how to finish it.

## Main files

The [draft welcome](draft-welcome.component.ts) shows recipients and suggestions.
The [personal setup tests](personal-chat-setup.spec.ts) cover plan choices and
the [welcome checks](welcome-required.spec.ts) cover incomplete onboarding.

## How it connects

The [workspace](../workspace.component.ts) supplies the assignment and receives
the member’s choices. The [session](../../../../../../state/conversations/session/chat-session.store.ts)
keeps the draft while the account and allowance are checked.

## How to run or test it

Check an unfinished welcome, a replaced account and a recovered draft before sending.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/workspace/welcome/**/*.spec.ts'
```
