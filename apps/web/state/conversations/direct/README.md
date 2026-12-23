# Direct and group chat

Someone opening a colleague's message should see only the part of the
conversation they can still read. When they reply, the screen needs to know
whether Server saved their message.

## What it is responsible for

Ask for the last row of a page again when reading the next one. If the
person left and rejoined, discard the earlier rows. Keep the original
command id when a reply goes missing so the screen can check the result.

## Main files

- [Command ids](command-id.ts) distinguish a new request from a later
  check of the same request.
- [Colleague lookup](colleague-lookup.ts) matches names to member ids and
  keeps the latest names when a search returns a different page.
- [Chat requests](chat-api.ts) load conversations, messages, colleagues and
  participants. They also send changes and check saved receipts.
- [Command and result types](chat-api.types.ts) describe what each request
  can send and when the screen should clear access or offer another check.

## How it connects

The [chat screen](../../../src/app/chat/direct-chat.ts) and its [participant
panel](../../../src/app/chat/direct-chat-participants.ts) ask for these reads.
The [list store](../conversation-list.store.ts) looks up a missing saved link.
The [retry helper](../../connection/read-retry.ts) stops when the page closes.
Only a saved list or message read can retry here. A command is sent once.

## How to run or test it

Run the [request tests](chat-api.spec.ts) and the [screen tests](../../../src/app/chat/direct-chat.spec.ts)
from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='../state/conversations/direct/*.spec.ts'
nice -n 10 npm test -w apps/web -- --watch=false --include='app/chat/direct-chat.spec.ts'
```
