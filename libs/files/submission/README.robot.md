# File submission contracts

Use `@opencrane/files-scanning` for the ClamAV request and verdict,
`@opencrane/files-inspection/refusal` for the reason a file failed
inspection and `@opencrane/files/refusals` for shared failures.
[Storage](../storage/README.robot.md) imports the same `FileUnavailable`
constructor from the [shared module](../main/README.robot.md).

## Retried file ids

Use `FileRefusalKind.ReusedId` from `@opencrane/files/refusals` for the
`id_reused` response (HTTP 409). A member upload, screenshot and assistant
publication cannot use one another’s receipts. A [replayed Computer report](../../../apps/server/src/chat/reports/README.md)
that would change the saved publication remains refused.

## Inspection

Server supplies the [worker launcher](../../../apps/server/src/files/inspection/inspect-file.ts).
Use the [inspection contract](../inspection/README.robot.md) for parser limits
and safe refusal codes. Only the worker imports the parser.

## Scanner

Server supplies [scanFile](../scanning/README.robot.md#scanner) for the configured silo.
Recheck access before accepting the verdict. A failure to reach the scanner
leaves the upload unconfirmed.

## Refusals

Use the [shared file errors](../main/README.robot.md) when the member lacks
access, a request is invalid or an upload dependency is unavailable.

## Inputs from Server

`ownConversation` requires the creator unless `FileAccess.allowParticipant`
permits a participant. A team session always requires the creator and
current team membership. Set `uploading` for writes to enforce the shared
workspace rule. A delivery command checks both rights.


Import `UploadInput` and `FileCommand` from `@opencrane/files-submission/options`.
Upload input carries the original bytes. A command carries only the fields for
a file event. Use the registered event schema before reading the chat.
Only checked [event fields](../../events/definitions/src/definition.types.ts)
reach the receipt comparison. A delivery must match the member and exact
bytes of the saved upload.

`FileOptions` from `@opencrane/files-submission/options` supplies the
silo, event store, scan function and a
client that can write a file. The acknowledgement contains an object tag
and a nullable version identifier. `InspectedFileOptions` also requires the
format check supplied by Server. Server keeps the member feed and the full
storage client for authenticated routes and downloads.

## Upload workflow

`@opencrane/files-submission/upload` exposes `uploadFile`, `findPreviousUpload`,
and `uploadIdentity`. The [file contract](../../events/files/src/file-events.ts)
supplies `maximumFileBytes`. The same 20 MiB limit applies to Fastify's body
parser, the scanner and each upload. A repeated key must identify the same bytes
and source. A saved receipt takes precedence over a newer scan result.
Use [AppendStatus](../../event-store/receipts/src/append-receipt.ts) for a
confirmed write, conflict or outage. The scanner owns the malware refusal.

For a new upload, inspect the bytes, ask for a scan and run the supplied
access check again before accepting the answer. Check the digest before
storing anything. A screenshot always requires the access callback.
A member can attach a clean file with an overdue warning. Screenshots and
assistant publications require a current virus list. Store clean bytes
before requesting a conditional append. Record a rejection without storing
infected bytes.

## Assistant files

Use [`@opencrane/files-submission/assistant-file`](src/assistant-file.ts)
for one file in a completed turn report. Import the report types and
`ArtifactPublication` from [the submission options](src/options.types.ts).
[Server](../../../apps/server/src/files/artifacts.ts)
records the original list and sends an `ArtifactSubmission` for each new file.
Deduct its size from the turn allowance before reporting `remainingBytes`.
Supply the reader separately so a reported refusal never reads the bytes.

`publishArtifact` returns a reported refusal or `too_large` without reading
the file. A size or SHA-256 mismatch returns `invalid_file`. Otherwise the
operation calls `uploadFile` with the turn ID. An infection or a known refusal
returns the fixed reason. Other failures reach Server so the publication can
resume. Server records the result in the conversation.

Run [assistant publication](../../../apps/server/test/files/publication/assistant-files.test.ts)
and [receipt checks](../../../apps/server/test/files/delivery/file-upload-failures.test.ts)
with Docker, the test NATS binary and a disposable PostgreSQL database in `PG_TEST_URL`.

## Conversation records

Import `ownConversation`, `verifySavedUpload` and `fileCommand` from
`@opencrane/files-submission/commands`. Check the session type and membership
against the saved conversation. A team session also requires the creator's
current team membership. Delivery must match an upload by the same member
with the same digest.

Read the history before making a single conditional append to the conversation.
When a caller supplies an access check, bind it to the append with a two-second
deadline. A retry must match the earlier command. Return the saved warning
even when a later scan would give a different verdict.

Run [command refusals](../../../apps/server/test/files/requests/file-command-refusals.test.ts)
and [upload retries](../../../apps/server/test/files/delivery/upload.test.ts) with the test
NATS server, Docker and a disposable PostgreSQL database in `PG_TEST_URL`.
