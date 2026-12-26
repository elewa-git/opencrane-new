# File delivery

## What this is

List the files a member can see and match each request to its saved upload.
A member who has left and rejoined a conversation can only see files from
their current membership.

## Where it fits

Within [Files](../README.md), the [file route](../../../apps/server/src/files/routes.ts)
checks membership
before asking [Delivery](src/delivery/list.ts) for the current list. Delivery
checks the PostgreSQL projection against the uploads recorded in NATS JetStream.
Server reads the authorised bytes through [Storage](../storage/README.md).

```mermaid
flowchart LR
  server["Server"] -.-> delivery["File delivery"]
  delivery -.-> submission["Submission<br/>shared refusals"]
  delivery -.-> log["Event Store and Events<br/>saved uploads"]
  delivery -.-> tables["Projections<br/>visible files"]
  delivery -->|check progress| db["PostgreSQL<br/>file and chat records"]
  server -.-> storage["Storage<br/>authorised file bytes"]
```

## What it is responsible for

- Tell Server when to wait for a recent upload before displaying the file list.
- List files from the current join and show other participants only screenshots.
- Check a requested file path against the saved upload.

## Processes it handles

**A member looks for a new attachment.** Server asks
[Delivery](src/delivery/README.md) whether any saved uploads are missing
from the list. A new message alone does not delay the response. The creator
can see all the files available since joining. Other authorised participants
can see screenshots. If there are none, their list request is refused.

**A member opens a file.** Match the path to the saved upload and check
that the member can see it before Server asks for the bytes.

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

- [Delivery](src/delivery/README.md) explains file access and how to test it.
- [Submission](../submission/README.md) explains inspection and virus scanning.
- [Storage](../storage/README.md) explains file transfers and credential renewal.
- [Package contract](README.robot.md) links the public names to their owners.
