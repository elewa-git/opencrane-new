# Direct and group chat

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation state](../README.md) › Direct and group chat

**Talking with colleagues**

Open a colleague's chat → **Read and reply** → Confirm the message was saved

Someone opening a colleague's message should see only the part of the conversation they can
still read. If the connection drops after they reply, the screen checks whether Server saved
the message before offering another try.

## What it is responsible for

Ask for the last row of a page again when reading the next one. If the
person left and rejoined, discard the earlier rows. Keep the original
command id when a reply goes missing so the screen can check the result.

## Main files

[Keyboard focus and scrolling](view/README.md) keep pending browser actions
with the current conversation.

- [Transcript decisions](transcript.ts) keep a newer live row only if the
  same history remains visible. They also update the selected conversation
  after a membership change and match drafts to their recipients.
- [The page store](page.store.ts) owns one visit. It loads the signed-in
  member before the directory and conversation list. It stops requests when
  the member leaves and clears protected content when access ends. Switching
  chats cancels the old selection. Its late replies cannot start another
  assistant lookup or move keyboard focus, even after reopening the same chat.
- [Live updates](updates/README.md) bind the listeners for one visit and check
  each message before the page changes the visible chat.
- [Page states](page.types.ts) and [read states](../read-state.types.ts) distinguish lost access to the page
  from a single failed read. They also describe which actions need the browser.
- [Conversation rows](rows.store.ts) look up the selected chat only in the
  visible list. They keep it visible when it is on an older page and discard a
  late refresh after a newer membership change.
- [History](history.store.ts) holds the messages, last position and generation
  for one chat. It drops late replies after a switch and tells the page when
  the socket can resume.
- [Child review](review/child-review.store.ts) checks a group message and excludes
  people who joined after it. The member can change the assistant or audience
  before confirming. A [pending request](review/child-review.types.ts) keeps the
  original id so a status check never starts the work again.
- [Command ids](requests/command-id.ts) distinguish a new request from a later
  check of the same request.
- [Colleague lookup](participants/colleague-lookup.ts) matches names to member ids and
  keeps the latest names when a search returns a different page.
- [Colleague search](participants/colleagues.store.ts) keeps known names and ignores late results.
- [Participants](participants/participants.store.ts) checks the current group and changes its membership.
- [Archive choices](archive/archive.store.ts) track the original join and the saved list position.
- [Drafts](sending/draft.store.ts) remember the unsent text for each colleague or
  conversation. Changing the people in a group requires a new audience review.
- [Sending](sending/sending.store.ts) keeps creation and the first message together
  until confirmed. Its [command types](sending/sending.types.ts) keep the original
  text and recipients alongside the command id.
- [Chat requests](requests/chat-api.ts) load conversations, messages, colleagues and
  participants. They also send changes and check saved receipts.
- [Command and result types](requests/chat-api.types.ts) describe what each request
  can send and when the screen should clear access or offer another check.

## How it connects

The chat screen keeps the messages, drafts and people for one visit together and shows them
to the member.

The [chat screen](../../../src/app/features/conversations/direct/direct-chat.component.ts) gives each visit a
socket. It handles focus, scrolling and the address. It reports when messages
are visible so the page can use the same [read marker](../history/read-marker.store.ts)
as the assistant workspace.
The [list store](../list/conversation-list.store.ts) looks up a missing saved link.
The [retry helper](../../connection/reads/read-retry.ts) stops when the page closes.
The request helper sends a command once. When Server reports that it is still
applying access, the sending store can try the same message again with its
original id. A lost reply calls for a status check before another send.

### Business logic

- Someone who leaves and rejoins loses the earlier rows from view.
- A lost reply is checked under its original id before anything is sent again.
- Losing access clears protected content, and switching chats discards late results from the
  previous one.

## How to run or test it

Run the [child review tests](review/child-review.store.spec.ts),
[request tests](requests/chat-api.spec.ts), [leaving and signing out](../../../src/app/features/conversations/direct/checks/direct-chat-lifetime.spec.ts)
and [screen tests](../../../src/app/features/conversations/direct/direct-chat.component.spec.ts)
from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='../state/conversations/direct/**/*.spec.ts'
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/conversations/direct/**/*.spec.ts'
```
