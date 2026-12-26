# File inspection and scanning

Use `@opencrane/files-submission/scanner` for the ClamAV request and verdict,
`@opencrane/files-submission/inspection-refusal` for the reason a file failed
inspection and `@opencrane/files-submission/refusals` for shared failures.
[Storage](../storage/README.robot.md) imports the same `FileUnavailable`
constructor from this package. Neither operation starts when the package loads.

## Retried file ids

Use `fileIdReused` from `@opencrane/files-submission/refusals` for the
`id_reused` response (HTTP 409). A member upload, screenshot and assistant
publication cannot use one another’s receipts. A [replayed Computer report](../../../apps/server/src/chat/reports/README.md)
that would change the saved publication remains refused.

## Inspection

Server passes [its inspection function](../../../apps/server/src/files/inspection/inspect-file.ts)
to each submitted upload. It resolves to the recognised MIME type or rejects
with a fixed refusal. Only the [worker entry point](../../../apps/server/src/files/inspection/types-worker.ts)
reads the message and invokes the [parser](src/types-worker.ts). Running this
parser inside the worker keeps the deadlines and memory limits effective.

The worker has five seconds to start. Inspection has 1.5 seconds once the worker
signals readiness. The worker limits old and young generations to 64 and 16 MiB
and the stack to 4 MiB. An Office archive and any embedded workbook share the
80 MiB expanded size and 2,000 part limits.

For a plain text upload the parser checks each decoded character in turn.
Building an array of every character can exhaust the worker on a 20 MiB
report. The [large text tests](../../../apps/server/test/inspection/plain-text.test.ts)
exercise that limit with valid Unicode and a control character in the last byte.

The worker sends a fixed reason in the error cause. [inspectionReason](src/inspection-refusal.ts)
checks the code and falls back to `invalid_file`. See the
[upload API](../../../docs/architecture/upload-api.md) for the public codes and
[server checks](../../../apps/server/test/files/requests/file-reasons.test.ts) for examples.

## Scanner

[scanFile(settings, bytes, binding)](src/scanner.ts) needs an HTTPS URL ending
in `/scan/upload`, a CA file, a private key path, an issuer and a silo. Supply
one manifest digest or a file containing one or two approved digests. The
binding identifies the silo and file. See [Server's scanner settings](../../../apps/server/src/files/README.robot.md).

[Server startup](../../../apps/server/src/main.ts) supplies `SCANNER_URL`,
`SCANNER_CA_FILE`, `TOKEN_SIGNING_KEY_FILE` and `TOKEN_ISSUER`.
`SCANNER_APPROVED_MANIFEST_FILE` takes precedence over `SCANNER_MANIFEST_DIGEST`.

The client sends up to 20 MiB after the service accepts the headers. The
attempt has a 60-second limit. The complete JSON reply must fit in 4 KiB.
The result must match the upload and the approved virus list. Only clean
and infected verdicts are valid in the reply. The upload service alone
decides whether the approved list is out of date.

Await `scanFile` to obtain a validation function. After rechecking access,
await that function to get a `ScanVerdict`. Import this type from
`@opencrane/files-submission/options`. It follows the [recorded scan
results](../../events/files/src/file-event-type.ts). A clean result changes from
`clean` to `outdated` when the list reaches 24 hours old. Malware still gives
`infected`. [Scanner tests](../../../scripts/upload-scanner.test.mjs) exercise
mismatched replies and changes to the approved digests.

## Refusals

[refusals.ts](src/refusals.ts) defines `FileRefusal` and `FileUnavailable`.
Use `conversationRefused` for a request that cannot reveal whether a file exists.
`parseFileInput` converts a Zod validation error to an invalid request.
`isDependencyOutage` recognises transport failures and unavailable services.
[Server](../../../apps/server/src/files/README.robot.md) supplies the identity
and access check for the command.

## Inputs from Server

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

For a new upload, inspect the bytes, ask for a scan and run the supplied
access check again before accepting the answer. Check the digest before
storing anything. A screenshot always requires the access callback.
A member can attach a clean file with an overdue warning. Screenshots and
assistant publications require a current virus list. Store clean bytes
before requesting a conditional append. Record a rejection without storing
infected bytes.

## Assistant files

Use [`@opencrane/files-submission/assistant-file`](src/assistant-file.ts)
for one file in a completed turn report. [Server](../../../apps/server/src/files/artifacts.ts)
records the original list and supplies the remaining byte allowance, turn ID,
upload key and a function that reads the bytes from the computer.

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
