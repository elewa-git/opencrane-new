# File submission

## What this is

Check incoming files and record uploads, refusals and deliveries in the chat.
In the [Files domain](../README.md), this package inspects the contents and
checks the virus scan before Server stores a file. A familiar filename can
hide another format.

## Where it fits

[Server](../../../apps/server/src/files/routes.ts) checks the member’s session
and calls [uploadFile](src/upload.ts). The [screenshot route](../../../apps/server/src/computers/screenshots.ts)
and [assistant uploads](../../../apps/server/src/files/artifacts.ts) use the
same checks. [Server](../../../apps/server/src/files/inspection/README.md) starts a worker
thread that runs the format checks in this package.
[The scanner client](src/scanner.ts) sends the bytes to the separate
[ClamAV service](../../../infra/clamav/service.mjs) over HTTPS.

Server supplies a [storage client](../storage/README.md) for MinIO.
[The file command](src/commands.ts) checks access to the conversation and
records the result through [Event Store](../../event-store/README.md).
The event in NATS JetStream identifies the file. MinIO holds its contents.
The [development stack](../../../infra/dev-stack/scanner-settings.ts) uses
[the scanner](src/scanner.ts) to send a sample through the same client
before declaring the service ready.

```mermaid
flowchart LR
  server["apps/server<br/>upload routes"] -.-> submission["libs/files/submission<br/>checks and uploads"]
  setup["Development stack<br/>scanner check"] -.-> submission
  submission -.-> chat["libs/conversations<br/>chat participation"]
  submission -.-> store["libs/event-store<br/>saved upload results"]
  submission -->|checks file format| worker["Worker thread<br/>document inspection"]
  submission -->|sends bytes over HTTPS| scanner["ClamAV<br/>virus checks"]
  submission -->|stores accepted files| storage["MinIO<br/>private file storage"]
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
The [assistant file test](../../../apps/server/test/files/publication/assistant-files.test.ts)
also needs Docker, the [NATS binary](../../../scripts/fetch-nats.sh) and a
disposable PostgreSQL database in `PG_TEST_URL`.

```sh
nice -n 10 npm run typecheck -w @opencrane/files-submission
nice -n 10 npx vitest run apps/server/test/files/publication/assistant-files.test.ts
nice -n 10 npx vitest run apps/server/test/files/requests/office-upload.test.ts scripts/upload-scanner.test.mjs
```

Use the same identity when a member retries an upload after losing the reply.

```ts
import { uploadIdentity } from '@opencrane/files-submission/upload';

const fileId = uploadIdentity('example', 'team-chat', 'member', 'request-1');
```

## Where to read more

- [The domain map](../../../docs/architecture/areas.md#files) separates submission, delivery and storage.
- [Source guide](src/README.md) locates the parser, scanner and refusal codes.
- [Inspection and scan contracts](README.robot.md) give the limits and settings.
- [Upload API](../../../docs/architecture/upload-api.md) lists the reasons for refusals.
