# Chat messages

A person can send a message, retry it after a lost reply or stop an assistant's response.

See [Conversation turns](../README.md) for the surrounding code.

## What it is responsible for

Check the sender, attachments and saved message before accepting a retry.
Only the person who requested a turn can stop it. Stop waits for active reports
to finish saving and then goes ahead of queued reports in that conversation.

## Main files

- [Bridge input types](bridge-input.types.ts) describe the session, saved chat rows
  and files used to prepare a turn.
- [commands.ts](commands.ts) handles conversation creation, messages, Stop and saved history.
- [display.ts](display.ts) selects the saved fields a chat page may show.
- [write-priority.ts](write-priority.ts) orders writes in memory for each store and conversation.

## How it connects

[Server](../../../../../../apps/server/src/chat/routes.ts) supplies a final access
check. The command loads the [saved facts](../history/chat-summary.ts) first.
It asks Event Store to append one event at the expected position, then verifies
the saved result. Changed retries cause a conflict. [Computer reports](../../../../../../apps/server/src/chat/reports.ts)
use the same local ordering as Stop.

## How to run or test it

Run [the write priority test](../../../../../../apps/server/test/write-priority.test.ts)
from the repository root. This test checks independent Stops in two chats.

```sh
nice -n 10 npx vitest run apps/server/test/write-priority.test.ts
```
