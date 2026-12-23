# File submission

## What this is

Inspect a file, verify its virus scan and record the outcome in the chat.
In the [Files domain](../README.md), this package checks a proposed
attachment before Server stores it. A familiar filename can hide another
format, so inspection opens the document and checks its contents.

## Where it fits

The [upload route](../../../apps/server/src/files/routes.ts) calls these
checks through [Files](../main/README.md). It calls the
[file command](src/commands.ts) directly to save the result in the conversation.
Inspection runs on a worker thread inside Server. Scanning runs in the separate
[ClamAV service](../../../infra/clamav/service.mjs). The
[development stack](../../../infra/dev-stack/scanner-settings.ts) sends a
sample through the same scanner client when it checks readiness.

```mermaid
flowchart LR
  server["Server"] -.-> files["Files · main"]
  server -.->|records a file outcome| submission["Submission"]
  submission -.-> chat["Conversations<br/>session and membership"]
  submission -.-> store["Event Store"]
  store --> log["NATS JetStream<br/>conversation history"]
  dev["Development stack"] -.-> files
  files -.-> submission
  submission -->|checks document type| worker["Worker thread"]
  submission -->|sends bytes over HTTPS| scanner["ClamAV"]
  storage["Storage"] -.->|uses the same error class| submission
```

## What it is responsible for

- Check who may upload or deliver a file and recognise an earlier attempt.
- Check the contents against the supported formats and filename.
- Limit how much memory and time a document reader can use.
- Match a scan result to the submitted bytes and the approved virus list.
- Distinguish a refused file from a service outage.

## Processes it handles

**A member uploads a report.** `inspectFile` checks the format. Server then
calls `scanFile` with the bytes and the upload identity. The call returns a
function that checks the result again after Server rechecks access.

**The scanner reports an infection.** The verdict stays `infected` even
when the virus list is overdue. The [file command](src/commands.ts)
records the rejection. The infected file stays out of storage.

## How to run or test it

Run from the repository root. The scanner tests start a local HTTPS service.

```sh
nice -n 10 npm run typecheck -w @opencrane/files-submission
nice -n 10 npx vitest run apps/server/test/office-upload.test.ts scripts/upload-scanner.test.mjs
```

Use the package directly when checking inspection on its own.

```ts
import { inspectFile } from '@opencrane/files-submission';

const drawing = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
const mime = await inspectFile('drawing.svg', drawing);
```

## Where to read more

- [Source guide](src/README.md) locates the worker, scanner and refusal codes.
- [Inspection and scan contracts](README.robot.md) give the limits and settings.
- [Upload API](../../../docs/architecture/upload-api.md) lists the reasons for refusals.
