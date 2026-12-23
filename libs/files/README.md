# Files

## What this is

Inspect uploads, check virus scans and connect to file storage for OpenCrane.
A separate worker checks what a file contains. The server checks access and
saves the upload result. Backup and restore tools use the same storage client.

## Where it fits

This back-end library serves the [server](../../apps/server/README.md) and
the tools that set up and restore an installation. It uses a private scanner
and connects to [MinIO](../../GLOSSARY.md#minio-file-storage), the file store.

```mermaid
flowchart LR
  server["apps/server<br/>file requests"] -.-> files["libs/files<br/>upload checks and storage"]
  package["infra/package<br/>backup and restore"] -.-> files
  dev["infra/dev-stack<br/>local setup"] -.-> files
  files -.-> auth["libs/auth<br/>short-lived credentials"]
  files -.-> events["libs/events<br/>file digests"]
  files -->|sends bytes for scanning| scanner["ClamAV<br/>virus scanner"]
  files -->|stores and retrieves files| minio["MinIO<br/>file storage"]
```

## What it is responsible for

- Check file contents against the name and supported formats.
- Limit the time and memory available to document parsers.
- Check that a scanner reply belongs to this upload and uses an approved virus list.
- Return fixed refusal reasons without exposing private parser or service details.
- Read the current short-lived storage credentials for each request.

## Processes it handles

1. **A person attaches a document.** The server asks Files to check its contents.
   The worker reports the file type or a reason for refusing the upload.
2. **A scan finishes.** Files checks the reply against the submitted bytes.
   The server checks access again and asks Files to confirm the scan is still valid.
3. **An operator backs up a file.** The backup tool downloads it through the
   storage client. The tool can cancel this download without interrupting other reads.

## How to run or test it

Run these commands from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/files
nice -n 10 npx vitest run apps/server/test/file-reasons.test.ts apps/server/test/svg-upload.test.ts
nice -n 10 npx vitest run scripts/upload-scanner.test.mjs scripts/storage-lease.test.mjs
```

Check the contents before requesting a virus scan.

```ts
import { inspectFile } from '@opencrane/files';

const mime = await inspectFile('notes.txt', Buffer.from('Meeting at ten.'));
```

## Where to read more

- [Inspection and storage limits](README.robot.md) describe the checks and deadlines.
- [Server file routes](../../apps/server/src/files/README.md) explain access and delivery.
- [Upload responses](../../docs/architecture/upload-api.md) list the refusal reasons.
- [Scanner service](../../infra/clamav/README.md) explains how virus lists are updated.
