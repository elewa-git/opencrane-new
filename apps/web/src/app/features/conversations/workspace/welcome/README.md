# Starting an assistant chat

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Conversations](../../README.md) › [Assistant workspace](../README.md) › Starting an assistant chat

**Starting an assistant conversation**

Open assistant workspace → **Pick recipient and plan** → Draft and send message

Members use this view to choose who receives a new message and how to pay for a personal
chat. When setup permits, it offers starter messages to help them begin. Choosing one fills
the draft, but only the member can send it.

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

### Business logic

```mermaid
flowchart TD
  decision{"Is welcome unfinished?"} -->|Yes| yesPath["Show how to finish it"]
  decision -->|No| noPath["Check remaining setup"]
```

- Completing welcome does not guarantee chat access, because access, model and budget checks
  still apply.

## How to run or test it

Check an unfinished welcome, a replaced account and a recovered draft before sending.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/workspace/welcome/**/*.spec.ts'
```
