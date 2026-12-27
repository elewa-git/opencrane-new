# Storage client contract

Server and the backup and restore tools import
[storageClient(url, leaseFile)](src/storage.ts) from `@opencrane/files-storage`.
The client shares `FileUnavailable` with upload routes through
`@opencrane/files/refusals`.

## Configuration

Use an HTTP or HTTPS endpoint with no credentials and a root path.
The client reads the current credentials on every request. Other Files modules
use this client so they never receive the storage keys.
Keep credential renewal with the
[issuer](../../../infra/package/object-credentials.mjs).

## Storage credentials

Only the [Files client](src/storage.ts),
[readiness probe](../../../infra/package/object-lease-ready.mjs) and
[pilot backup and restore client](../../../infra/package/pilot-storage.ts)
may import [`readStorageLease`](src/storage-lease.ts). The client imports it locally.
The other two readers use `@opencrane/files-storage/lease`.
The [dependency rules](../../../.dependency-cruiser.cjs) enforce this within
this package and in app tests. Run `nice -n 10 npm run lint:deps` to check the callers.

Each call reads the current JSON file at the supplied path. It requires a non-empty
access key, secret key and session token, and an integer expiry in milliseconds.
The reader rejects expired leases and leases with more than 15 minutes left.
Never log the credentials it returns.

## Transfers

Each client uses `AsyncLocalStorage` to keep one caller's time and cancellation
limits separate from another's. Ordinary requests have a 60-second limit.
Use `withBounds({ signal, timeoutMs }, operation)` to apply caller limits or
`getObjectBounded(bucket, address, bounds)` to include the initial region lookup.

Only expected downloads stream directly. Headers are limited to 16 KiB and
other response bodies to 64 KiB before the SDK can buffer them. An HTTP 503
becomes `FileUnavailable('object_store')` before the SDK loses the status.
Import that constructor from [Files](../main/README.robot.md) so
the storage package never depends on its caller in Files.

## Verification

[Lease tests](../../../scripts/storage-lease.test.mjs) use a local HTTP server.
[Readiness tests](../../../scripts/object-credentials.test.mjs) check both expiry bounds.
[Import tests](../../../scripts/dependency-graph.test.mjs) reject any additional reader.
[Failure tests](../../../apps/server/test/files/delivery/file-storage-failures.test.ts) cover
HTTP 503 and unexpected response bodies. [Package tests](../../../scripts/package-storage.test.mjs)
require Docker and run the packaged MinIO binary with temporary credentials.
The [runtime licences](../../../apps/server/README.robot.md#file-upload-runtime-licences)
cover the storage client and inspection libraries.
