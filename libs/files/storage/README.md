# File storage

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Files](../README.md) › File storage

**Keeping conversation files**

Accept the checked file → **Transfer its original bytes** → Serve or back it up

## What this is

A shared file has to remain available after the upload finishes, whether a member downloads
it or an operator backs it up. File storage moves the original contents to and from MinIO,
the private file store. The conversation history separately records where each file was
saved.

## Where it fits

[Server](../../../apps/server/src/main.ts) creates a [client](src/storage.ts).
The [upload route](../../../apps/server/src/files/routes.ts)
uses it to store accepted files. [Backup](../../../infra/package/object-backup.ts)
and [restore](../../../infra/package/object-restore.ts) use the same client
to transfer the bytes separately from the event history.

A lease is a file of temporary credentials for MinIO. The client,
[readiness probe](../../../infra/package/object-lease-ready.mjs) and
[pilot recovery tools](../../../infra/package/pilot-storage.ts) use the
[same check](src/storage-lease.ts) to refuse an expired lease.

```mermaid
flowchart LR
  server["Server"] -.-> storage["Storage"]
  recovery["Backup and restore"] -.-> storage
  storage -.->|reads current credentials| lease["Lease reader"]
  probe["Readiness probe"] -.-> lease
  pilot["Pilot recovery tools"] -.-> lease
  storage -.->|shares the outage error| files["Files<br/>shared errors"]
  storage -->|transfers bytes| minio["MinIO"]
```

### Business logic

- Current credentials are read for every request, so a running client can use renewed ones.
- Credentials are refused if they have expired, have more than 15 minutes left or lack any
  key.
- Stopping one backup cancels its own download, while another reader can continue.
- Downloaded files are streamed. Other responses, including error messages, have size
  limits.

<details>
<summary>Technical details</summary>

Connect to MinIO using the current short-lived storage credentials.
In the [Files domain](../README.md), this package transfers the original
bytes. The conversation history records where the file was saved.

</details>

## What it is responsible for

- Read the current credentials for each request so a running client can use a renewal.
- Reject a lease if it has expired, has more than 15 minutes left or lacks any key.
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
- [Credential issuer](../../../infra/package/object-credentials.mjs) renews the lease.
