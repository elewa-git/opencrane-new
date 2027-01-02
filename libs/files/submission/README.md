# File submission

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Files](../README.md) › File submission

**Sharing a file in a conversation**

Choose or produce a file → **Check and record it** → Show the outcome in chat

## What this is

A member sharing a report needs to know whether it was accepted, even if the connection
drops. File submission guides each incoming file through its format check and virus scan,
then records the outcome in the chat. Files produced by an assistant and screenshots go
through the same checks.

## Where it fits

```mermaid
flowchart LR
  server["apps/server<br/>upload routes"] -.-> submission["libs/files/submission<br/>checks and uploads"]
  submission -.-> failures["libs/files/main<br/>shared refusals"]
  submission -.-> store["libs/event-store<br/>saved upload results"]
  submission -->|requests format| worker["Server worker<br/>document inspection"]
  worker -.-> parser["libs/files/inspection<br/>file parsers"]
  submission -->|asks for a scan| scanner["libs/files/scanning<br/>ClamAV client"]
  submission -->|stores accepted files| storage["MinIO<br/>private file storage"]
```

### Business logic

- The sender's access is checked at the start and again before the scan result is accepted.
- An assistant's file must match the size and digest in its report, where the digest
  identifies the exact contents. A mismatch appears as a refusal in the chat.
- An infected file is recorded as rejected and kept out of storage, even when the virus list
  is overdue.

<details>
<summary>Technical details</summary>

Check incoming files and record uploads, refusals and deliveries in the chat.
In the [Files domain](../README.md), this package requests inspection and
checks the virus scan before Server stores a file. A familiar filename can
hide another format.

[Server](../../../apps/server/src/files/routes.ts) checks the member’s session
and calls [uploadFile](src/upload.ts). The [screenshot route](../../../apps/server/src/computers/screenshots.ts)
and [assistant uploads](../../../apps/server/src/files/artifacts.ts) use the
same checks. [Server](../../../apps/server/src/files/inspection/README.md) starts a worker
thread that runs the [format checks](../inspection/README.md).
[The scanner client](../scanning/README.md) sends the bytes to the separate
[ClamAV service](../../../infra/clamav/service.mjs) over HTTPS.

Server supplies a [storage client](../storage/README.md) for MinIO.
[The file command](src/commands.ts) checks access to the conversation and
records the result through [Event Store](../../event-store/README.md).
The event in NATS JetStream identifies the file. MinIO holds its contents.
The [development stack](../../../infra/dev-stack/scanner-settings.ts) uses
[the scanner](../scanning/src/scanner.ts) to send a sample through the same client
before declaring the service ready.

</details>

## What it is responsible for

- Check who may upload or deliver a file and recognise an earlier attempt.
- Check that an assistant's file matches the size and digest in its report.
- Ask the worker to check the contents before sending the bytes for scanning.
- Recheck access before accepting the [scan result](../scanning/README.md).
- Use [shared refusals](../main/README.md) to distinguish a refusal from a service outage.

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

- [The domain map](../../../docs/architecture/areas.md#files) describes the file packages.
- [Source guide](src/README.md) explains how Server submits an upload.
- [Submission contracts](README.robot.md) explain how to check access and reuse a saved result.
- [Upload API](../../../docs/architecture/upload-api.md) lists the reasons for refusals.
