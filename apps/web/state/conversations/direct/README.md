# Direct and group chat

Someone opening a colleague's message should see only the part of the
conversation they can still read. When they reply, the screen needs to know
whether Server saved their message.

## What it is responsible for

Ask for the last row of a page again when reading the next one. If the
person left and rejoined, discard the earlier rows. Keep the original
command id when a reply goes missing so the screen can check the result.

## Main files

- [Transcript decisions](transcript.ts) keep a newer live row only if the
  same history remains visible. They also update the selected conversation
  after a membership change and match drafts to their recipients.
- [Page and read states](page.types.ts) distinguish lost access to the page
  from a single failed read.
- [Child review](child-review.store.ts) checks a group message and excludes
  people who joined after it. The member can change the assistant or audience
  before confirming. A [pending request](child-review.types.ts) keeps the
  original id so a status check never starts the work again.
- [Command ids](command-id.ts) distinguish a new request from a later
  check of the same request.
- [Colleague lookup](colleague-lookup.ts) matches names to member ids and
  keeps the latest names when a search returns a different page.
- [Colleague search](colleagues.store.ts) keeps known names and ignores late results.
- [Participants](participants.store.ts) checks the current group and changes its membership.
- [Archive choices](archive.store.ts) track the original join and the saved list position.
- [Drafts](draft.store.ts) remember the unsent text for each colleague or
  conversation. Changing the people in a group requires a new audience review.
- [Sending](sending.store.ts) keeps creation and the first message together
  until confirmed. Its [command types](sending.types.ts) keep the original
  text and recipients alongside the command id.
- [Chat requests](chat-api.ts) load conversations, messages, colleagues and
  participants. They also send changes and check saved receipts.
- [Command and result types](chat-api.types.ts) describe what each request
  can send and when the screen should clear access or offer another check.

## How it connects

The [chat screen](../../../src/app/chat/direct-chat.ts) passes its current
selection and access checks to each store. The screen still owns focus and
scrolling. It uses the same [read marker](../read-marker.store.ts) as the
assistant workspace.
The [list store](../conversation-list.store.ts) looks up a missing saved link.
The [retry helper](../../connection/read-retry.ts) stops when the page closes.
The request helper sends a command once. When Server reports that it is still
applying access, the sending store can try the same message again with its
original id. A lost reply calls for a status check before another send.

## How to run or test it

Run the [child review tests](child-review.store.spec.ts),
[request tests](chat-api.spec.ts) and [screen tests](../../../src/app/chat/direct-chat.spec.ts)
from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='../state/conversations/direct/*.spec.ts'
nice -n 10 npm test -w apps/web -- --watch=false --include='app/chat/direct-chat.spec.ts'
```
