# Reviewing conversation recipients

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Conversation state](../../README.md) › [Direct and group chat](../README.md) › Reviewing conversation recipients

**Starting a group conversation**

Choose colleagues or a group → **Review who will receive it** → Send the first message

Before writing to several people, a sender needs to see exactly who will receive the
message. This part keeps the chosen people, or the group membership the sender reviewed,
until the message is sent.

## What it is responsible for

Track each selected colleague once and reject a group larger than the
conversation limit. Keep the reviewed position with the list until sending.

## Main files

The [recipient picker](recipient-picker.store.ts) loads and checks the selection.
The [types](recipient-picker.types.ts) keep a reviewed group separate from a single person.

## How it connects

The recipient picker shows these choices and the draft uses the reviewed list for the first
message.

The [picker](../../../../src/app/features/conversations/recipients/README.md)
renders these choices. The [draft](../sending/draft.store.ts) uses the
reviewed list for the first message.

### Business logic

```mermaid
flowchart TD
  decision{"Is the group within the limit?"} -->|Yes| yesPath["Keep the reviewed list"]
  decision -->|No| noPath["Refuse the group"]
```

- Each selected colleague counts once.
- A group larger than the conversation limit is refused.
- The reviewed position stays with the list so that an outdated membership can be
  recognised.

## How to run or test it

Run the [store checks](recipient-picker.store.spec.ts) for selection and stale
membership, then the [screen checks](../../../../src/app/features/conversations/recipients/README.md).
