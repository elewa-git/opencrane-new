# Files contracts

## Entry point

Import from `@opencrane/files`. The [public entry point](src/index.ts) exports
`inspectFile`, `scanFile`, `ScanVerdict`, `storageClient`, `FileRefusal`,
`FileUnavailable`, `inspectionReason`, `isDependencyOutage` and `parseFileInput`.
Access checks, the final upload decision and the conditional event append remain in
[Server](../../../apps/server/src/files/README.robot.md).

## Inspection

[types.ts](src/submission/types.ts) starts [types-worker.ts](src/submission/types-worker.ts)
as a sibling via `import.meta.url`. Keep the worker private. It expects `parentPort`
and `workerData` and must never run when the package is imported.

The worker has five seconds to start. Inspection has 1.5 seconds once the worker
signals readiness. The worker limits old and young generations to 64 and 16 MiB
and the stack to 4 MiB. An Office archive and any embedded workbook share the
80 MiB expanded size and 2,000 part limits.

The worker sends a fixed reason in the error cause. `inspectionReason` checks
the code and falls back to `invalid_file`. See the [upload API](../../../docs/architecture/upload-api.md)
for the public codes and the [server checks](../../../apps/server/test/file-reasons.test.ts)
for examples.

## Scanner

[scanFile](src/submission/scanner.ts) sends up to 20 MiB over HTTPS after the
service accepts the request headers. It limits the whole attempt to 60 seconds
and the JSON reply to 4 KiB. The result must match the upload and approved list.
The caller rechecks the result after verifying access. The list reaching 24 hours
old turns a clean result into `outdated`. Malware still gives `infected`.
See the [scanner tests](../../../scripts/upload-scanner.test.mjs) and
[approval settings](../../../apps/server/src/files/README.robot.md).

## Storage

[storageClient](src/storage/storage.ts) reads the current lease on each request.
Each client uses `AsyncLocalStorage` to keep one caller's time and cancellation
limits separate from another's. Ordinary requests have a 60-second limit.
Only expected downloads stream directly. Headers are limited to 16 KiB and other
response bodies to 64 KiB before the SDK can buffer them. An HTTP 503 becomes
`FileUnavailable` before the SDK loses the status.

[Lease tests](../../../scripts/storage-lease.test.mjs) use a local HTTP server.
[Package tests](../../../scripts/package-storage.test.mjs) require Docker and run
the packaged MinIO binary with temporary credentials. The [runtime licences](../../../apps/server/README.robot.md#file-upload-runtime-licences)
cover the inspection libraries and the storage client.
