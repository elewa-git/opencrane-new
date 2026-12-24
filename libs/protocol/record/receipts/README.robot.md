# Receipt contracts

## A saved change

Import `appendReceiptSchema` from `@opencrane/protocol-record-receipts`.
Require `status` equal to `appended` and `sequence` between 1 and
`Number.MAX_SAFE_INTEGER`, inclusive. This position belongs to one stream.
It cannot prove that a later publication has taken effect.

## Following a change

Import `saved` and `projectionState` from
[`@opencrane/protocol-record-receipts/progress`](src/progress.ts).
The status `appended` confirms that the change was saved. The group directory
and the permission service can each be `current` or `applying`. Checking one
does not establish that the other has caught up.

## Files and screenshots

Use `fileUploadReceiptSchema` after a successful upload. It extends the receipt
with the `fileId` and optional `scanWarning` from the
[file event](../../../events/main/src/file-events.ts).
Only `outdated` is accepted as a warning. A retry can return the original
file id. A refusal cannot replace the receipt.

## Verification

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-record-receipts`.
The [upload cases](test/file-upload-receipt.test.ts) check that the event
and reply use the same fields. They reject a missing id, an unsafe position
and an invalid warning.
