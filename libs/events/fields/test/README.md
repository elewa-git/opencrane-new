# Text examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Common event fields](../README.md) › Text examples

**Saving messages and reports**

Write a message → **Test its characters** → Rebuild the chat history

A message that the database cannot store would cause trouble when a worker rebuilds the chat
history. These tests try sample text against the shared check without opening a database.
Spaces and properly paired characters, such as those used for emoji, should come through
intact.

## What it is responsible for

Keep whitespace and valid pairs of UTF-16 code units intact. Reject NUL
and unpaired surrogates before an event can reach a worker.

## Main files

[storage-safe-text.test.ts](storage-safe-text.test.ts) passes independent
strings to the [text schema](../src/storage-safe-text.ts).

## How it connects

The [event tests](../../../../tests/events/registry/test/conversation-plaintext.test.ts) check the
same restrictions on messages, approvals, command previews and routine instructions.

### Business logic

- A failure on valid text means ordinary messages could be changed or refused.
- A failure on invalid text means characters the database cannot store could reach a worker.

<details>
<summary>Technical details</summary>

Check the characters PostgreSQL accepts in JSONB without opening a database.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/fields/test` from the repository root.
