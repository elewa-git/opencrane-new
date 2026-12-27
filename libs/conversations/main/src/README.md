# Conversation source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Main](../README.md) › Conversation source

**Chatting with people and assistants**

Server receives a message → **Check participants and save** → Choose history for the reply

A chat message has to reach the right people and give the assistant enough history to
answer. This source code follows that journey through participation, private or shared
sessions, and the turns in which an assistant works.

## What it is responsible for

Check who can participate, save the message and choose earlier exchanges
for the next assistant reply. Keep enough information to recognise a retry.

## Main files

- [Declared module paths](../package.json) point callers to the file that owns each operation.
- [Participation](participation/README.md) checks joins, changes the list and closes chats.
- [Sessions](sessions/README.md) checks private access and selects the text an assistant may receive.
- [Turns](turns/README.md) saves messages, orders Stop requests and checks side conversations.

## How it connects

[Server](../../../../apps/server/src/chat/routes.ts) handles HTTP requests and supplies
the final access check for writes. The [message command](turns/messages/commands.ts)
loads saved facts before that check and writes through Event Store. If the caller
changes the message on a retry, Server returns a conflict.

The [public imports](../package.json) include separate entry points for commands,
participation, private sessions and summaries. [The contracts](../README.robot.md)
list their names.

### Business logic

- Enough detail is kept to recognise a retry, and a changed message on a retry causes a
  conflict.

<details>
<summary>Technical details</summary>

Follow a message from the person who sent it to the people or assistant who can read it.

See [Conversations](../README.md) for the surrounding code.

</details>

## How to run or test it

Run [the chat summary test](../../../../apps/server/test/conversations/summary/chat-summary.test.ts)
from the repository root with the local NATS test server installed.

```sh
nice -n 10 npx vitest run apps/server/test/conversations/summary/chat-summary.test.ts
```
