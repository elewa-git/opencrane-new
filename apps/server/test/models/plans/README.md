# Personal model plans

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Model configuration](../README.md) › Personal model plans

**Using a personal model plan**

Member sets up a plan → **Check plan and limits** → Assistant starts a private turn

A member can use a personal model plan for private turns with their assistant. These tests
follow the plan settings through to a private turn, checking status, trial limits and how
spending is authorised. A failure could mean that a paid turn uses the wrong approval route,
or that one setup problem blocks other chats.

## What it is responsible for

Check personal plan status, trial limits and the route used when authorising a paid turn.

## Main files

- [Personal chat setup](personal-chat-setup.test.ts) checks the provider, welcome, model grants
  and spending limits needed to start a conversation.
- [Setup failures](personal-chat-failure.test.ts) interrupt the provider's budget history read.
  They check that other chats stay available and the warning keeps private details out of the log.
- [personal-plan-turn.test.ts](personal-plan-turn.test.ts)
- [personal-plan.test.ts](personal-plan.test.ts)
- [personal-plan-memory-gateway.test.ts](personal-plan-memory-gateway.test.ts)

## How it connects

Signed-in members see their plan settings and status through the model routes, which rely on
the behaviour checked here.

[Model routes](../../../src/models/README.md) expose the settings and status to a signed-in
member.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/plans
```
