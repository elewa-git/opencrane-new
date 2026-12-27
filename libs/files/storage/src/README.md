# File storage

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Files](../../README.md) › [File storage](../README.md) › Source

**Keeping conversation files**

Read the current credentials → **Connect to private storage** → Store or retrieve the attachment

Attachments are kept in a private store that is opened with short-lived credentials. This
code reads the latest credentials for each request, so transfers can continue after a
renewal. It is a good starting point when a renewal fails or storage gives an unexpected
response.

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

### Business logic

```mermaid
flowchart TD
  decision{"Do the credentials pass the key and expiry checks?"} -->|Yes| yesPath["Use them for this request"]
  decision -->|No| noPath["Refuse the credentials"]
```

- Each download has its own time limit and cancellation, so stopping a backup leaves other
  readers running.

## How to run or test it

From the repository root, run
`nice -n 10 npx vitest run scripts/storage-lease.test.mjs`.
The test starts a local HTTP server.
