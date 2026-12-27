# File storage

Read and write attachments in MinIO using the latest short-lived credentials.

## What it is responsible for

Keep the time limit and cancellation signal for each download separate.
An operator can cancel a backup without interrupting another reader.

## Main files

[storage.ts](storage.ts) creates a MinIO client that reads the lease for each request.
Start with the client if a credential renewal fails or the storage service
returns an unexpected response.

[storage-lease.ts](storage-lease.ts) checks the keys and expiry time. Only the
[three storage readers](../README.robot.md#storage-credentials) may receive the keys.

## How it connects

The [server](../../../../apps/server/src/main.ts) supplies the storage address
and the file containing the current credentials. The [upload route](../../../../apps/server/src/files/routes.ts)
stores accepted bytes. [Backup](../../../../infra/package/object-backup.ts) uses
the same client to retrieve them.

## How to run or test it

From the repository root, run
`nice -n 10 npx vitest run scripts/storage-lease.test.mjs`.
The test starts a local HTTP server.
