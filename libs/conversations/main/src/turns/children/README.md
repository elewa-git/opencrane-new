# Side conversations

A person can ask an assistant to pick up a message in a separate conversation.

See [Conversation turns](../README.md) for the surrounding code.

## What it is responsible for

Keep the first input waiting until a saved activation matches the parent request,
the new conversation and that input. Even an activated conversation must wait if
Server has no address for the service that checks a new start.

## Main files

[Origin](origin.ts) checks access to both conversations before showing a link
to the exact message that started the side chat.

[child-hold.ts](child-hold.ts) reads the saved request and activation through
Event Store. [Child access](../child-access.ts) separately checks whether the
reader still has access through the parent conversation.

## How it connects

[Server](../../../../../../apps/server/src/chat/bridge-conversation.ts) checks whether
to release the first input to the assistant's computer. When the computer reports
a start, [Server checks again](../../../../../../apps/server/src/chat/bridge-turn-admission.ts)
before asking for permission to spend. A mismatched activation leaves the work waiting.

## How to run or test it

Run [the child summon test](../../../../../../apps/server/test/child-summon.test.ts)
from the repository root with the [test services](../../../README.robot.md#tests).

```sh
nice -n 10 npx vitest run apps/server/test/child-summon.test.ts
```
