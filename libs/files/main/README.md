# Files

## What this is

Inspect uploads, check virus scans and connect to file storage for OpenCrane.
When a person attaches a document to a chat, the server needs to know what the
file contains and whether it is safe to keep. This library checks the bytes and
the scanner's answer. The server decides who can attach or open the file.

## Where it fits

Files runs inside the process that imports it. The [server](../../../apps/server/src/main.ts)
sets up its scanner and storage client. The [upload route](../../../apps/server/src/files/routes.ts)
runs document inspection in a worker thread, then asks the separate
[ClamAV service](../../../infra/clamav/service.mjs) to scan the bytes.

MinIO keeps the file contents. The [server command](../../../apps/server/src/files/commands.ts)
records the result in the conversation's event stream in NATS JetStream.
[Backup](../../../infra/package/object-backup.ts) and
[restore](../../../infra/package/object-restore.ts) use the same storage client.

```mermaid
flowchart LR
  server["apps/server<br/>chat attachments"] -.-> files["libs/files<br/>inspection and storage"]
  backup["infra/package<br/>backup and restore"] -.-> files
  dev["infra/dev-stack<br/>scanner setup"] -.-> files
  files -->|sends bytes over HTTPS| scan["ClamAV<br/>virus scanner"]
  files -->|reads and writes files| store["MinIO<br/>object storage"]
  server -->|records upload or rejection| log["NATS JetStream<br/>conversation events"]
```

## What it is responsible for

- Check the file's contents against its name and the supported formats.
- Limit how much time and memory document readers can use.
- Match the scanner's reply to the submitted bytes and the approved virus list.
- Read the latest short-lived storage credentials for each request.

## Processes it handles

1. **A person attaches a report.** The server checks the document and the person's
   access, then requests a scan. It rechecks access before accepting the result,
   stores the bytes in MinIO and records `file.uploaded` with the storage location.
2. **The scanner finds malware.** The server records `file.rejected` and tells the
   person why. No copy of the infected file goes to MinIO.
3. **The upload response gets lost.** The server checks the repeated request
   against the saved file details. A matching retry returns the original result,
   including any warning about an outdated virus list.

## How to run or test it

Run these checks from the repository root. The scanner and storage tests use
local services so the tests can supply mismatched replies and expired credentials.

```sh
nice -n 10 npm run typecheck -w libs/files/main
nice -n 10 npx vitest run apps/server/test/file-reasons.test.ts apps/server/test/svg-upload.test.ts
nice -n 10 npx vitest run scripts/upload-scanner.test.mjs scripts/storage-lease.test.mjs
```

The first step identifies the file type. A separate virus scan still has to pass.

```ts
import { inspectFile } from '@opencrane/files';

const mime = await inspectFile('notes.txt', Buffer.from('Meeting at ten.'));
```

## Where to read more

- [Files in the domain map](../../../docs/architecture/areas.md#files) explains who owns uploads.
- [Application responsibilities](../../../ARCHITECTURE.md#application-responsibilities) places the server and workers.
- [Why NATS JetStream holds saved events](../../../docs/adr/0001-event-store-nats-jetstream.md) explains how upload results survive a restart.
- [File contracts](README.robot.md) give the inspection, scanning and storage limits.
- [Upload responses](../../../docs/architecture/upload-api.md) list the reasons a file can be refused.
