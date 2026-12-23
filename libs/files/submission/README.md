# File submission

## What this is

Check incoming files and record uploads, refusals and deliveries in the chat.
In the [Files domain](../README.md), this package inspects the contents and
checks the virus scan before Server stores a file. A familiar filename can
hide another format.

## Where it fits

The [upload route](../../../apps/server/src/files/routes.ts) calls these
operations through [uploadFile](src/upload.ts). The
[screenshot route](../../../apps/server/src/computers/screenshots.ts) and
[assistant publications](../../../apps/server/src/files/artifacts.ts) use
the same operation. Server supplies a storage client for MinIO. The file
record in NATS JetStream identifies the stored bytes.
[Files](../main/README.md) also exposes the individual
checks to the development stack.
Inspection runs on a worker thread inside Server. Scanning runs in the separate
[ClamAV service](../../../infra/clamav/service.mjs). The
[development stack](../../../infra/dev-stack/scanner-settings.ts) sends a
sample through the same scanner client when it checks readiness.

```mermaid
flowchart LR
  server["apps/server<br/>routes and assistant files"] -.->|supplies bytes or a reader| submission["libs/files/submission<br/>file checks and uploads"]
  files["libs/files/main<br/>shared file operations"] -.-> submission
  submission -.-> chat["libs/conversations<br/>session and membership"]
  submission -.-> store["libs/event-store<br/>conversation records"]
  store -->|reads and saves changes| log["NATS JetStream<br/>saved file events"]
  submission -->|checks document type| worker["Worker thread<br/>isolated file inspection"]
  submission -->|sends bytes over HTTPS| scanner["ClamAV<br/>virus checks"]
  submission -->|stores clean bytes| storage["MinIO<br/>private file storage"]
```

## What it is responsible for

- Check who may upload or deliver a file and recognise an earlier attempt.
- Check that an assistant's file matches the size and digest in its report.
- Check the contents against the supported formats and filename.
- Limit how much memory and time a document reader can use.
- Match a scan result to the submitted bytes and the approved virus list.
- Distinguish a refused file from a service outage.

## Processes it handles

**A member uploads a report.** Submission checks the format and asks the
scanner to verify the bytes. It checks conversation access again before
recording the upload. If the reply is lost, the same request returns the
saved result.

**An assistant shares a report.** Server saves the list of files for this turn.
[Submission](src/assistant-file.ts) asks Server for the bytes of one file at a time.
If they differ from the report, Server shows a refusal in the chat.

**The scanner reports an infection.** The verdict stays `infected` even
when the virus list is overdue. The [file command](src/commands.ts)
records the rejection. The infected file stays out of storage.

## How to run or test it

Run from the repository root. The scanner tests start a local HTTPS service.
The [assistant file test](../../../apps/server/test/assistant-files.test.ts)
also needs Docker, the [NATS binary](../../../scripts/fetch-nats.sh) and a
disposable PostgreSQL database in `PG_TEST_URL`.

```sh
nice -n 10 npm run typecheck -w @opencrane/files-submission
nice -n 10 npx vitest run apps/server/test/assistant-files.test.ts
nice -n 10 npx vitest run apps/server/test/office-upload.test.ts scripts/upload-scanner.test.mjs
```

Use the package directly when checking inspection on its own.

```ts
import { inspectFile } from '@opencrane/files-submission';

const drawing = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
const mime = await inspectFile('drawing.svg', drawing);
```

## Where to read more

- [The domain map](../../../docs/architecture/areas.md#files) separates submission, delivery and storage.
- [Source guide](src/README.md) locates the worker, scanner and refusal codes.
- [Inspection and scan contracts](README.robot.md) give the limits and settings.
- [Upload API](../../../docs/architecture/upload-api.md) lists the reasons for refusals.
