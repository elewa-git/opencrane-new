# Text examples

Check the characters PostgreSQL accepts in JSONB without opening a database.

## What it is responsible for

Keep whitespace and valid pairs of UTF-16 code units intact. Reject NUL
and unpaired surrogates before an event can reach a worker.

## Main files

[storage-safe-text.test.ts](storage-safe-text.test.ts) passes independent
strings to the [text schema](../src/storage-safe-text.ts).

## How it connects

The [event tests](../../../../tests/events/registry/test/conversation-plaintext.test.ts) check the
same restrictions on messages, approvals, command previews and routine instructions.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/fields/test` from the repository root.
