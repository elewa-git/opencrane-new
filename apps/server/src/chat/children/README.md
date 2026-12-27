# Side conversations

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Chat](../README.md) › Side conversations

**Taking a group message further**

Pick a group message → **Review the audience** → Ask the assistant to continue

Sometimes a message in a group deserves a closer look in a separate conversation. This part
lets a member choose who takes part, then opens a side conversation where an assistant can
continue from that message.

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

The website submits each reviewed step here, and a private service is asked to admit the
assistant's first turn.

[Protocol](../../../../../libs/protocol/conversations/children/README.md) checks the messages.
[Conversations](../../../../../libs/conversations/main/src/turns/children/README.md)
owns the request and activation rules. The [private client](child-start-client.ts)
asks Agent Gateway to admit the first turn. See the [chat contract](../README.robot.md#saved-first-child-turn)
for the checks before that turn may run.

### Business logic

- The member's right to read the source and the chosen audience are both checked before the
  side chat is created.
- Retrying the same request returns its saved progress.
- Recovery pauses between attempts when a result is uncertain.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/children
```
