# Conversation recipients

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Conversations](../README.md) › Conversation recipients

**Starting a colleague chat**

Search for colleagues → **Review the recipients** → Send the first message

Before writing to several people, a sender needs to be sure who will read the message. This
picker lets them add colleagues one at a time or choose one group and review its members.
The conversation begins only when the first message is sent.

## What it is responsible for

Show each person once. Offer a full list when more than three names are
selected. Return focus to the button when the sender closes that review.
A group may have up to 97 people, including the sender. Choosing colleagues
one at a time leaves room for the sender by allowing up to 96 others.

## Main files

- [The picker](recipient-picker.component.ts) forwards choices and moves keyboard focus.
- [The template](recipient-picker.component.html) shows the people and the review dialog.
- [The store](../../../../../state/conversations/direct/recipients/recipient-picker.store.ts) reads group
  pages and keeps the chosen people and the position of the reviewed membership together.

## How it connects

Direct chat supplies the colleague search and receives the reviewed list, then the server
checks that a chosen group is still current before accepting the message.

[Direct chat](../direct/direct-chat.component.ts) supplies the colleague search
and receives the reviewed selection. Server checks that the group is still current
before it accepts the first message.
[Protocol](../../../../../../../libs/protocol/chat/participants/src/participants.ts) checks each page
of groups and the members the sender can review. The store ignores a reply
when the sender has chosen another group. A failed group lookup leaves
individual selection available. Closing the picker cancels outstanding reads.

### Business logic

- Each person appears once, and a full list is offered when more than three names are
  selected.
- A group can have up to 97 people including the sender, so individual selection allows up
  to 96 others.
- If a group lookup fails, the sender can still choose people individually.
- Choosing another group means replies about the earlier one are ignored, and closing the
  picker cancels unfinished reads.

## How to run or test it

Run the [selection tests](recipient-picker.component.spec.ts) and
[request tests](../../../../../state/conversations/direct/recipients/recipient-picker.store.spec.ts)
from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='app/features/conversations/recipients/*.spec.ts' \
  --include='../state/conversations/direct/recipients/recipient-picker.store.spec.ts'
```
