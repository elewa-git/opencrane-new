# File delivery contracts

Server imports the [list and path checks](src/list.ts) from
`@opencrane/files-delivery`. It supplies the member and conversation after
checking access. The result describes saved uploads and contains no file bytes.

## Restart and delivery

Import `alreadyDelivered` from [the receipt module](src/receipt.ts) through
`@opencrane/files-delivery/receipt`. Pass the rows already read for the
conversation in their original order. A `file.delivered` record must match both
`fileId` and `computerId`. Older receipts without an outcome count, as do
`saved` and `kept_existing`. Stop at the first match. An invalid delivery
before that point raises the schema error. Other events are ignored.
Server still checks access and control before a new transfer.

## Package contracts

- [Scanning](../scanning/README.robot.md) provides `scanFile` and `ScanVerdict`.
- [Files](../main/README.robot.md) provides `FileRefusal`, `FileUnavailable`,
  `isDependencyOutage` and `parseFileInput`.
- [Inspection](../inspection/README.robot.md) provides `inspectionReason`.
- [Storage](../storage/README.robot.md) provides `storageClient`. It imports
  `FileUnavailable` from Files so all callers see the same class.

[Server](../../../apps/server/src/files/README.robot.md) also imports the
[conversation commands](../submission/README.robot.md#conversation-records)
directly from Submission. Recovery tools can use the storage client without
loading chat history code.

## Delivery

Use `fileListApplying` from `@opencrane/files-delivery` after checking the
member's access. Read the two projection positions and the latest outstanding
upload together. Return true for missing or invalid positions, or when an
upload is waiting. Check later events after the greater of the two positions.
The event read has a ten-second deadline. Reject any event from another silo.
Server returns the waiting response without sending a partial list.

Import [`FileListOptions`](src/list.types.ts) from `@opencrane/files-delivery/list/types`.
It selects `silo`, `store` and `db` from
`ParticipationOptions` in `@opencrane/people-groups/options`.
Pass the caller's current join position and the original creator ID
from [Server](../../../apps/server/src/files/routes.ts). `visibleFiles` uses
the list from Projections. Return the whole list to the creator. For anyone
else, return only screenshots or raise `FileRefusal` if there are none.

`findFileAtPath` checks paths from the current join onwards. For a matching
row, read the event at its saved position with a ten-second deadline. Require
`file.uploaded`, the expected silo, stream, conversation ID and file ID.
Return the saved file to Server. If no path matches, return `undefined`.
Server must still check screenshot access before retrieving the object.

## Verification

Run the [caller tests](README.md#how-to-run-or-test-it). The
[storage failure tests](../../../apps/server/test/files/delivery/file-storage-failures.test.ts)
check that callers recognise a storage outage through the public class.
