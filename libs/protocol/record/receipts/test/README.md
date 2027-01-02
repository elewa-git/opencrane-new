# File receipt examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Record messages](../../README.md) › [Receipts for saved changes](../README.md) › File receipt examples

**Saving a conversation file**

Upload a screenshot → **Check the file receipt** → Confirm it was saved

Someone who uploads a screenshot needs to know that it was really saved. These examples show
which receipts the browser can accept as confirmation. A failure could mean the browser
trusts a receipt with no file id, an invalid stream position or a damaged warning.

## What it is responsible for

Reject a missing file id, an invalid stream position or a damaged warning.
Leave the scanner and network outside these tests.

## Main files

The [upload suite](file-upload-receipt.test.ts) covers the upload size limit,
fresh saves and older virus lists.

## How it connects

Developers use the results to confirm that the upload size limit, fresh saves and replies
with older virus lists are still handled correctly, while the scanner and network stay
outside the tests.

Compare the [receipt fields](../src/append-receipt.ts) with the
[file event](../../../../events/files/src/file-events.ts).

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/record/receipts/test` at the root.
