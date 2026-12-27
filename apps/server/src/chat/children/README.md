# Side conversations

Let a group member ask an assistant to continue a message with a selected audience.

## What it is responsible for

Check who may read the source and review the audience before creating a
child conversation. Return the saved progress for the same request when
a member retries.

## Main files

[Routes](child-routes.ts) verify the signed review, submit each step and
return the current status. [Recovery](child-recovery.ts) reads incomplete
requests in pages. It pauses between attempts when a result is uncertain.
The service logger records the cause if the worker cannot read a page.

## How it connects

[Protocol](../../../../../libs/protocol/conversations/children/README.md) checks the messages.
[Conversations](../../../../../libs/conversations/main/src/turns/children/README.md)
owns the request and activation rules. The [private client](child-start-client.ts)
asks Agent Gateway to admit the first turn. See the [chat contract](../README.robot.md#saved-first-child-turn)
for the checks before that turn may run.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/children
```
