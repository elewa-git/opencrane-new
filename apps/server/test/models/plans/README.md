# Personal model plans

Follow plan settings through to a private assistant turn.

## What it is responsible for

Check personal plan status, trial limits and the route used when authorising a paid turn.

## Main files

- [Personal chat setup](personal-chat-setup.test.ts) checks the provider, welcome, model grants
  and spending limits needed to start a conversation.
- [Setup failures](personal-chat-failure.test.ts) keep other chats accessible and
  check the warning written when Server cannot load personal settings.
- [personal-plan-turn.test.ts](personal-plan-turn.test.ts)
- [personal-plan.test.ts](personal-plan.test.ts)
- [personal-plan-memory-gateway.test.ts](personal-plan-memory-gateway.test.ts)

## How it connects

[Model routes](../../../src/models/README.md) expose the settings and status to a signed-in
member.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/plans
```
