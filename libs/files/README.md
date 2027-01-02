# Files

[OpenCrane](../../README.md) › [Libraries](../README.md) › Files

**Sharing a document in a chat**

Member chooses a file → **Inspect its contents** → Scan the same contents

## What this is

A filename cannot prove what a document contains. When a member shares a drawing with an
assistant, its contents must be recognised and scanned for viruses first. The file stays out
of the chat until those checks pass and the member's access has been checked again.

## Where it fits

Server uses these checks to accept or refuse each upload, and recovery tools use the same
storage connection for backups.

The [upload route](../../apps/server/src/files/routes.ts) checks who may attach
a file. These packages help the server and the recovery tools handle its contents.

- [Shared refusals](main/README.md) give file operations one way to report a failure.
- [Delivery](delivery/README.md) matches each request to an upload the member can see.
- [Inspection](inspection/README.md) identifies file contents in a worker started by Server.
- [Submission](submission/README.md) rechecks access and records the upload outcome.
- [Scanning](scanning/README.md) verifies that the [ClamAV service](../../infra/clamav/service.mjs)
  scanned the same bytes against an approved virus list.
- [Storage](storage/README.md) connects to MinIO for uploads, downloads and backups.

MinIO holds the file itself. The [file command](submission/src/commands.ts)
records the outcome in the conversation's event history in NATS JetStream.
A [backup](../../infra/package/object-backup.ts) also needs the stored files
because replaying events cannot recreate the original bytes.

```mermaid
flowchart LR
  server["apps/server<br/>chat attachments"] -.-> files["File delivery"]
  files -.-> failures["Shared refusals"]
  scan -.-> failures
  storage -.-> failures
  submission -.-> failures
  server -.->|runs in a worker| inspection["File inspection"]
  server -.-> storage["Storage"]
  submission -->|requests a virus scan| scan["Scanning<br/>ClamAV client"]
  storage -->|reads and writes files| objects["MinIO<br/>attachment storage"]
  server -.->|checks access and saves the result| submission["Submission"]
  submission -->|records the upload result| history["NATS JetStream<br/>conversation history"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Do the inspection and scan pass?"} -->|Yes| yesPath["Check access again before attaching"]
  decision -->|No| noPath["Keep the file out of the chat"]
```

- The member must have access to the chat, and that access is checked again when the upload
  outcome is recorded.
- The contents must agree with the filename, so a drawing renamed as plain text is refused
  with a reason and stays out of the conversation.
- A clean scan counts only when it covers the same bytes and uses an approved virus list.
- If the upload reply is lost, a matching retry returns the original result without adding a
  second attachment.
- Backups must include the stored files, because the event history cannot recreate them.

## What it is responsible for

- Check chat membership and record an upload, refusal or delivery once.
- Identify the file format and check that it agrees with the filename.
- Limit the time and memory spent inspecting a document.
- Match each scan result to the submitted bytes and the approved virus list.
- Connect callers to storage using current short-lived credentials.

## Processes it handles

1. **A member shares a drawing.** The server checks the file and obtains a
   clean scan. It saves the bytes in MinIO and records the attachment so
   the conversation can refer to it.
2. **A file fails inspection.** Renaming a drawing as plain text cannot
   make it a text attachment. The server returns a reason for refusal and
   the file stays out of the conversation.
3. **The upload reply is lost.** The server compares the repeated request
   with the saved details. If they match, the member gets the original
   result without a second attachment.

## How to run or test it

Run from the repository root. The [drawing tests](../../apps/server/test/files/requests/svg-upload.test.ts)
exercise inspection and refusal without a storage service or scanner.

```sh
nice -n 10 npm run typecheck -w @opencrane/files-delivery
nice -n 10 npx vitest run apps/server/test/files/requests/svg-upload.test.ts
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

- The [upload API](../../docs/architecture/upload-api.md) lists the reasons an attachment may be refused.
- [File handling contracts](delivery/README.robot.md) link each operation to its package.
- [Why JetStream keeps the event log](../../docs/adr/0001-event-store-nats-jetstream.md) explains how saved outcomes survive a restart.
