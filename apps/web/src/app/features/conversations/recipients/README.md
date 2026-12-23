# Conversation recipients

A sender can choose people individually or review the membership of a group
before starting a direct conversation.

## What it is responsible for

Show each person once. Keep a reviewed group's position with its member list
so the server can check whether the group changed before the first message.
Ignore a reply for a group the sender has since left.

## Main files

- [The picker](recipient-picker.component.ts) coordinates selection and keyboard focus.
- [The template](recipient-picker.component.html) shows the people and the review dialog.

## How it connects

[Direct chat](../../../chat/direct-chat.ts) supplies the colleague search
and receives the reviewed selection. [Protocol](../../../../../../../libs/protocol/main/src/chat.ts)
checks the pages of groups and their membership snapshots from Server.
A failed group lookup leaves individual selection available.

## How to run or test it

Run the [selection tests](recipient-picker.component.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/conversations/recipients/*.spec.ts'
```
