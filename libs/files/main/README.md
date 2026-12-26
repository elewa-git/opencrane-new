# Files for applications

## What this is

Give Server and infrastructure one place to import file checks and storage.
The [Files domain](../README.md) covers attachments from inspection to backup.
This package exposes the operations its callers need. Each operation runs in
the process that imports it.

## Where it fits

The [upload route](../../../apps/server/src/files/routes.ts) imports the checks
and the [server](../../../apps/server/src/main.ts) configures its storage client.
[Scanner setup](../../../infra/dev-stack/scanner-settings.ts) uses the same scan
as Server. The [recovery tools](../../../infra/package/disposable-object-target.ts)
use the same storage client to read and restore files.

When a member asks to open an attachment, Server checks the current chat
membership. [Delivery](src/delivery/list.ts) finds the upload in the PostgreSQL
read table and checks it against the saved event in NATS JetStream.
Server decides whether to return the file and reads the bytes from storage.
Delivery takes its silo, event store and database settings from the
[People participation contract](../../people/main/src/membership/groups/options.ts).

```mermaid
flowchart LR
  server["Server"] -.-> main["Files · main"]
  infra["Development stack,<br/>backup and restore"] -.-> main
  main -.-> submission["Submission"]
  main -.-> log["Event Store and Events<br/>saved uploads and their format"]
  main -.-> tables["Projections<br/>files since the current join"]
  main -->|check progress| db["PostgreSQL<br/>file and conversation records"]
  main -.-> storage["Storage"]
```

## What it is responsible for

- Tell Server when to wait for a recent upload before displaying the file list.
- List files from the current join and show other participants only screenshots.
- Check a requested file path against the saved upload.
- Expose file delivery, scan verification and the errors a caller can recognise.
- Expose the client for reading and writing files.
- Keep the implementation paths private to each package.

## Processes it handles

**A member attaches a document.** Server calls `inspectFile`, then `scanFile`.
It checks access again before accepting the scan and saving the result.
[Submission](../submission/README.md) checks the document. Server calls its
[file command](../submission/src/commands.ts) directly to record the outcome.

**A member looks for a new attachment.** Server asks
[Delivery](src/delivery/README.md) whether any saved uploads are missing
from the list. A new message alone does not delay the response. The creator
can see all the files available since joining. Other authorised participants
can see screenshots. If there are none, their list request is refused.

**An operator restores a file.** The recovery tools use `storageClient` to
connect to MinIO. [Storage](../storage/README.md) reads the current credentials
when it sends a request.

## How to run or test it

Run from the repository root. These tests use a worker thread and a local HTTP server.

```sh
nice -n 10 npm run typecheck -w @opencrane/files
nice -n 10 npx vitest run apps/server/test/files/requests/file-reasons.test.ts scripts/storage-lease.test.mjs
```

Check whether the file list has caught up before showing it. Use the signed-in
member's conversation and the projection settings supplied by Server.

```ts
import { fileListApplying, type FileListOptions } from '@opencrane/files/delivery';

async function canShowFiles(options: FileListOptions, conversationId: string)
{
  const applying = await fileListApplying(options, conversationId);
  return !applying;
}
```

## Where to read more

- [Public operations](src/index.ts) lists the names available to callers.
- [Delivery](src/delivery/README.md) explains file access and how to test it.
- [Submission](../submission/README.md) explains inspection and virus scanning.
- [Storage](../storage/README.md) explains file transfers and credential renewal.
- [Package contract](README.robot.md) links the public names to their owners.
