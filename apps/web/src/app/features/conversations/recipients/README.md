# Conversation recipients

Choose who should receive a new message. The sender can add colleagues
one at a time or review everyone in one group. Choosing the audience does
not create a conversation. Sending the first message does.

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

[Direct chat](../direct/direct-chat.component.ts) supplies the colleague search
and receives the reviewed selection. Server checks that the group is still current
before it accepts the first message.
[Protocol](../../../../../../../libs/protocol/main/src/chat.ts) checks each page
of groups and the members the sender can review. The store ignores a reply
when the sender has chosen another group. A failed group lookup leaves
individual selection available. Closing the picker cancels outstanding reads.

## How to run or test it

Run the [selection tests](recipient-picker.component.spec.ts) and
[request tests](../../../../../state/conversations/direct/recipients/recipient-picker.store.spec.ts)
from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='app/features/conversations/recipients/*.spec.ts' \
  --include='../state/conversations/direct/recipients/recipient-picker.store.spec.ts'
```
