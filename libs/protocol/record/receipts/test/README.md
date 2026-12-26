# File receipt examples

Show when a browser can confirm that a file was saved.

## What it is responsible for

Reject a missing file id, an invalid stream position or a damaged warning.
Leave the scanner and network outside these tests.

## Main files

The [upload suite](file-upload-receipt.test.ts) covers the upload size limit,
fresh saves and older virus lists.

## How it connects

Compare the [receipt fields](../src/append-receipt.ts) with the
[file event](../../../../events/files/src/file-events.ts).

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/record/receipts/test` at the root.
