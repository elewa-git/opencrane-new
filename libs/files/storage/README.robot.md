# Storage client contract

[storageClient(url, leaseFile)](src/storage.ts) is the sole export of
`@opencrane/files-storage`. Server and the backup and restore tools import
the client directly. It shares `FileUnavailable` with upload routes through
`@opencrane/files-submission/refusals`.

## Configuration

Use an HTTP or HTTPS endpoint with no credentials and a root path.
The client uses `@opencrane/auth/storage-lease` to read the current credentials
on every request. Other Files modules use this client so they never receive
the [storage keys](../../auth/main/README.robot.md#storage-credentials).
Keep credential renewal with the
[issuer](../../../infra/package/object-credentials.mjs).

## Transfers

Each client uses `AsyncLocalStorage` to keep one caller's time and cancellation
limits separate from another's. Ordinary requests have a 60-second limit.
Use `withBounds({ signal, timeoutMs }, operation)` to apply caller limits or
`getObjectBounded(bucket, address, bounds)` to include the initial region lookup.

Only expected downloads stream directly. Headers are limited to 16 KiB and
other response bodies to 64 KiB before the SDK can buffer them. An HTTP 503
becomes `FileUnavailable('object_store')` before the SDK loses the status.
Import that constructor from [Submission](../submission/README.robot.md) so
the storage package never depends on its caller in Files.

## Verification

[Lease tests](../../../scripts/storage-lease.test.mjs) use a local HTTP server.
[Failure tests](../../../apps/server/test/files/delivery/file-storage-failures.test.ts) cover
HTTP 503 and unexpected response bodies. [Package tests](../../../scripts/package-storage.test.mjs)
require Docker and run the packaged MinIO binary with temporary credentials.
The [runtime licences](../../../apps/server/README.robot.md#file-upload-runtime-licences)
cover the storage client and inspection libraries.
