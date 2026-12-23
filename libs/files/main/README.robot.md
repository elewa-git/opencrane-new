# Public file operations

Use `@opencrane/files` in Server, the development stack and the package tools.
The [public entry point](src/index.ts) only re-exports named bindings.

## Package contracts

- [Submission](../submission/README.robot.md) provides `inspectFile`, `scanFile`,
  `ScanVerdict`, `FileRefusal`, `FileUnavailable`, `inspectionReason`,
  `isDependencyOutage` and `parseFileInput`.
- [Storage](../storage/README.robot.md) provides `storageClient`. It imports
  `FileUnavailable` directly from Submission so all callers see the same class.

[Server](../../../apps/server/src/files/README.robot.md) also imports the
[conversation commands](../submission/README.robot.md#conversation-records)
directly from Submission. Recovery tools can use the storage client without
loading chat history code. Importing the public entry point starts no worker
or service.

## Delivery

Use `fileListApplying` from `@opencrane/files/delivery` after checking the
member's access. Read the two projection positions and the latest outstanding
upload together. Return true for missing or invalid positions, or when an
upload is waiting. Check later events after the greater of the two positions.
The event read has a ten-second deadline. Reject any event from another silo.
Server returns the waiting response without sending a partial list.

## Verification

Run the [caller tests](README.md#how-to-run-or-test-it). The
[storage failure tests](../../../apps/server/test/file-storage-failures.test.ts)
check that callers recognise a storage outage through the public class.
