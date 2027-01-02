# Shared file refusals

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Files](../README.md) › Shared file refusals

**Explaining a failed file request**

Attempt a file action → **Classify the failure** → Show a safe reply

## What this is

A member may lose access to a chat between choosing a file and sending it. They need a clear
reply that gives away nothing about what the chat contains. This package gives every file
service the same set of refusals and outage errors, so similar problems receive consistent
answers.

## Where it fits

[Server](../../../apps/server/src/files/routes.ts) turns these errors into
HTTP replies. [Delivery](../delivery/README.md) and [Submission](../submission/README.md)
use the same refusal for a private conversation. [Storage](../storage/README.md)
can report an outage without importing the upload workflow.

```mermaid
flowchart LR
  server["apps/server<br/>file routes"] -.->|checks error type| files["Files<br/>shared refusals"]
  delivery["Delivery<br/>visible files"] -.->|refuses access| files
  upload["Submission<br/>upload checks"] -.->|refuses invalid input| files
  storage["Storage<br/>object client"] -.->|reports outage| files
  server -->|returns safe status| web["Web<br/>chat attachments"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Did an unavailable service cause the failure?"} -->|Yes| yesPath["Report a service outage"]
  decision -->|No| noPath["Return the matching refusal"]
```

- If storage stops responding, the member can be told that the file service is unavailable
  without seeing its address.

<details>
<summary>Technical details</summary>

Give file requests the same refusal codes and service errors across the silo.
A member may lose access to a chat between selecting a file and sending it.
The [Files domain](../README.md) must refuse that request without disclosing
whether an attachment exists.

</details>

## What it is responsible for

- Match a file refusal to a public message and HTTP status.
- Preserve an inspection reason when an upload fails a content check.
- Distinguish an unavailable dependency from a refused action.

## Processes it handles

1. **A request refers to another chat.** Server can return a single refusal
   for missing access, regardless of which files the chat contains.
2. **A member repeats an upload with different bytes.** Submission reports
   a conflict so the old receipt cannot be used for a new file.
3. **Storage stops responding.** The client reports the outage. Server can
   explain that the file service is unavailable without revealing the endpoint.

## How to run or test it

Run from the repository root. The command tests use Docker, the test NATS
binary and a disposable PostgreSQL database in `PG_TEST_URL`.

```sh
nice -n 10 npm run typecheck -w @opencrane/files
nice -n 10 npx vitest run apps/server/test/files/requests/file-command-refusals.test.ts
```

Use the shared class when refusing an inaccessible conversation.

```ts
import { FileRefusal, FileRefusalKind } from '@opencrane/files/refusals';

const refusal = new FileRefusal(FileRefusalKind.Conversation);
```

## Where to read more

- [Source guide](src/README.md) locates the error types and helpers.
- [Failure contracts](README.robot.md) cover retries and service errors.
- [Upload API](../../../docs/architecture/upload-api.md) explains member replies.
