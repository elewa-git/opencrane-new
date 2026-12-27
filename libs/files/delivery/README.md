# File delivery

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Files](../README.md) › File delivery

**Sharing files in a conversation**

Save the checked upload → **List files the member can see** → Send the authorised bytes

## What this is

Someone opening a conversation expects to find the files shared there, including one
uploaded moments ago. File delivery builds that list and matches each request to its saved
upload. It runs after a file has been saved and before any contents are sent.

## Where it fits

Within [Files](../README.md), the [file route](../../../apps/server/src/files/routes.ts)
checks membership before asking [Delivery](src/list.ts) for the current list.
Delivery checks the PostgreSQL projection against the uploads recorded in NATS JetStream.
Server reads the authorised bytes through [Storage](../storage/README.md).
The [chat bridge](../../../apps/server/src/chat/bridge.ts) also asks Delivery
whether this Computer has already acknowledged the same file.

```mermaid
flowchart LR
  server["Server"] -.-> delivery["File delivery"]
  delivery -.-> files["Files<br/>shared refusals"]
  delivery -.-> log["Event Store and Events<br/>saved uploads"]
  delivery -.-> tables["Projections<br/>visible files"]
  delivery -->|check progress| db["PostgreSQL<br/>file and chat records"]
  bridge["Server chat bridge"] -.-> delivery
  server -.-> storage["Storage<br/>authorised file bytes"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the request match a saved upload the member can see?"} -->|Yes| yesPath["Server can fetch the bytes"]
  decision -->|No| noPath["The request is refused"]
```

- If a recent upload is missing from the list, Server waits for it to appear. A new message
  alone causes no delay.
- The creator sees every file available since joining, while other authorised participants
  see only screenshots. Their list request is refused if there are none.
- Someone who left and rejoined sees only files from their current membership.
- When a file is due to go to a Computer, an earlier receipt counts only if it names both
  that file and that Computer.

## What it is responsible for

- Match a saved receipt to both the file and its destination Computer.
- Tell Server when to wait for a recent upload before displaying the file list.
- List files from the current join and show other participants only screenshots.
- Check a requested file path against the saved upload.

## Processes it handles

**A member looks for a new attachment.** Server asks
[Delivery](src/README.md) whether any saved uploads are missing
from the list. A new message alone does not delay the response. The creator
can see all the files available since joining. Other authorised participants
can see screenshots. If there are none, their list request is refused.

**A member opens a file.** Match the path to the saved upload and check
that the member can see it before Server asks for the bytes.

## How to run or test it

Run `nice -n 10 npx vitest run libs/files/delivery/test` from the root to check
receipt matching without starting a Computer.

Run the upload tests from the repository root with Docker and the test NATS server.
The [upload tests](../../../apps/server/test/files/delivery/file-upload-failures.test.ts)
check a delayed upload, a missing checkpoint and a member who lost access.

```sh
nice -n 10 npm run typecheck -w @opencrane/files-delivery
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/files/delivery/file-upload-failures.test.ts
```

Check whether the file list has caught up before showing it. Use the signed-in
member's conversation and the projection settings supplied by Server.

```ts
import { fileListApplying } from '@opencrane/files-delivery';
import type { FileListOptions } from '@opencrane/files-delivery/list/types';

async function canShowFiles(options: FileListOptions, conversationId: string)
{
  const applying = await fileListApplying(options, conversationId);
  return !applying;
}
```

## Where to read more

- [Delivery](src/README.md) explains file access and how to test it.
- [Submission](../submission/README.md) explains inspection and virus scanning.
- [Storage](../storage/README.md) explains file transfers and credential renewal.
- [Package contract](README.robot.md) links the public names to their owners.
