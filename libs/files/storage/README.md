# File storage

## What this is

Connect to MinIO using the current short-lived storage credentials.
In the [Files domain](../README.md), this package transfers the original
bytes. The conversation history records where the file was saved.

## Where it fits

[Server](../../../apps/server/src/main.ts) creates a client through
[Files](../main/README.md). The [upload route](../../../apps/server/src/files/routes.ts)
uses it to store accepted files. [Backup](../../../infra/package/object-backup.ts)
and [restore](../../../infra/package/object-restore.ts) use the same client
to transfer the bytes separately from the event history.

```mermaid
flowchart LR
  server["Server"] -.-> main["Files · main"]
  recovery["Backup and restore"] -.-> main
  main -.-> storage["Storage"]
  storage -.->|reads current credentials| auth["Auth"]
  storage -.->|shares the outage error| submission["Submission"]
  storage -->|transfers bytes| minio["MinIO"]
```

## What it is responsible for

- Read the current credentials for each request so a running client can use a renewal.
- Keep one caller's time limit and cancellation signal separate from another's.
- Limit response headers and bodies before the client buffers them.
- Report an unavailable object store through the shared `FileUnavailable` error.

## Processes it handles

**A member downloads a file.** Server checks access. The client streams the
requested object from MinIO. It limits the size of other responses, including
error messages.

**An operator stops a backup.** The backup can cancel its own download,
including the initial lookup for the bucket. Another reader can continue.

## How to run or test it

Run from the repository root. The first test uses a local HTTP server.
The second uses Docker to run the packaged MinIO binary.

```sh
nice -n 10 npm run typecheck -w @opencrane/files-storage
nice -n 10 npx vitest run scripts/storage-lease.test.mjs scripts/package-storage.test.mjs
```

With the server's MinIO settings available, create a client for the current lease.

```ts
import { storageClient } from '@opencrane/files-storage';

const endpoint = process.env['MINIO_URL'];
const leaseFile = process.env['MINIO_CREDENTIALS_FILE'];
if (!endpoint || !leaseFile) throw new Error('Missing storage settings');
const objects = storageClient(endpoint, leaseFile);
```

## Where to read more

- [Storage contract](README.robot.md) gives the limits and failure cases.
- [Client implementation](src/storage.ts) shows how each transfer gets its own settings.
- [Storage credentials](../../../infra/package/object-credentials.mjs) shows how the package issues a lease.
