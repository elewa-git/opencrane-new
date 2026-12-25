# Conversation source

Follow a message from the person who sent it to the people or assistant who can read it.

See [Conversations](../README.md) for the surrounding code.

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

## How to run or test it

Run [the chat summary test](../../../../apps/server/test/conversations/summary/chat-summary.test.ts)
from the repository root with the local NATS test server installed.

```sh
nice -n 10 npx vitest run apps/server/test/conversations/summary/chat-summary.test.ts
```
