# File access contract

`GET /api/conversations/:conversationId/files` and
`GET /api/conversations/:conversationId/files/view` keep their current membership,
participation, join-position, private-session and file-specific checks after close.
The owner may still read a saved session file. Other participants retain only
their existing screenshot access. A removed or foreign member cannot list or
download private files.

Fastify limits the body of an upload to `maximumFileBytes` from the
[file contract](../../../../libs/events/files/src/file-events.ts).
That limit applies separately to each file. Use `FileReplyStatus` from
[the file error contract](../../../../libs/files/main/README.robot.md)
when an operation produces no file result. Keep the cause of a validation
error out of the reply. Log the error name for an unexpected failure
without logging the message, file name or uploaded bytes.

After checking chat access, Server passes the join position to
[Delivery](../../../../libs/files/delivery/README.robot.md#delivery). A missing
path returns 404 only for the creator. For another participant, refuse both
a missing path and a file that is not a screenshot. Only fetch the object
after these checks.

`@opencrane/files-submission/commands` reads upload permission from `sessionConfiguration` in the events
library. Shared-assistant uploads keep their existing refusal, after the same
creator and membership checks. A computer screenshot uses the chat reader's
access check. The server checks again inside the conditional file append.

The [shared upload operation](../../../../libs/files/submission/src/upload.ts)
also handles screenshots and assistant publications. Server chooses the
request identity and supplies the storage client and scan function.
The [upload adapter](inspection/upload.ts) supplies the inspector for attachments,
screenshots and assistant files.

[Assistant publication](artifacts.ts) records the ordered list before reading bytes.
Server reads from the WebSocket and enforces the 20 MiB limit across the list.
It writes `agent.file_publication_started` and `agent.file_changed` to the
conversation. Every retry counts the files already saved.
[File submission](../../../../libs/files/submission/src/assistant-file.ts)
checks one file against its declared size and digest before uploading it.
See the [publication contract](../../README.robot.md#assistant-file-publication).

`POST /api/conversations/:conversationId/files` still refuses a closed chat.
The file command reads the chat history, checks for a saved close, then uses one
conditional append to the conversation stream. A close or competing upload
cannot admit a later file record.

`scripts/real-upload-scanner.test.mjs` uses `launchScanner`, the shared HTTPS
service, the current `scanFile` and `uploadFile` functions, and a disposable NATS
event store. It keeps only object keys and sizes in memory. It skips real scan
checks unless `P5_SCANNER_MANIFEST`, `P5_SCANNER_APPROVED_SHA`,
`P5_SCANNER_IMAGE` and `P5_SCANNER_RELEASE` name separately reviewed fresh
inputs. Recovery also needs the corresponding `P5_SCANNER_NEXT_*` inputs with
a different approved manifest hash. The test refuses an old database, a bad
caller, an untrusted TLS connection and an outage before checking recovery.
Run it with a process deadline of 20 minutes. The launcher has its own
15-minute startup limit, and each upload scan has a 60-second limit.

The [scanner client](../../../../libs/files/scanning/src/scanner.ts) reads
`SCANNER_APPROVED_MANIFEST_FILE` before sending bytes, when the
scanner replies and again after the access check before it stores the upload.
The package mounts it read-only. It holds one approved SHA-256 digest at rest and
two during a scanner rollout. An absent or invalid file makes the scan unavailable.
Other deployments use `SCANNER_MANIFEST_DIGEST`. The authenticated reply must match
an approved digest at first validation and again before upload admission. A refusal
returns the typed scanner 503. Check the reply's own expiry, the caller pass and
the two-minute maximum even if the virus list is overdue.

For member attachments, the age of the approved list can only produce a warning.
When the last verified update is at least 24 hours old at final validation and
the scanner found no malware, save `scanWarning: "outdated"` on `file.uploaded`.
Return the stored warning on each retry, even if two scans overlapped an update.
Match the member, conversation, file ID, name, size, digest and source. An assistant
publication must match the original turn. A screenshot must match its capture.
Reusing a key across sources returns 409.
Chat and Files read the saved result even if the list has since been updated.
An infected verdict still gives 422. An expired result, failed check or outage
still gives 503. Assistant publications and screenshots need a current list.
