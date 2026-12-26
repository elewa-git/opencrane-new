# File event contracts

## Saved upload and delivery

Import `FileEventType`, `FileChangeType`, `FileScanResult` and `DocumentRefusal`
from `@opencrane/events-files/names` for comparisons. A virus scan can refuse
an infected upload. Document inspection can refuse a file for other reasons,
such as an unsupported format or an unsafe entry name.
Import `fileEvents` and the record schemas from `@opencrane/events-files`.
`agent.file_publication_started` binds one turn to a digest of the reported files.
Import `maximumFileBytes` from `@opencrane/events-files`. It applies to one file.
`file.uploaded` requires a positive size of at most 20 MiB, a name of at most 120
characters, a SHA-256 digest, MIME type and storage key. A screenshot may include
the Computer, generation, capture time and dimensions up to 4,096 pixels per side.
`file.rejected` records an infected file without a storage key.

A saved upload may have `scanWarning: "outdated"` when a scan found no malware
using a list last updated at least 24 hours earlier. A later refresh cannot
change a saved scan. A member may read a stored upload before the Computer
acknowledges delivery.

## Computer messages

Import `FileFrame`, `FileDeliveryOutcome` and `AttachmentMime` from
`@opencrane/events-files/delivery`. Server sends `file_begin`, `file_chunk` and
`file_end` over the existing socket. The Computer responds with `file_received`.
The saved `file.delivered` event includes the Computer and digest. It accepts
`saved`, `kept_existing` or no outcome on earlier records.

## Assistant files

Import `agentFileChangedDataSchema` from `@opencrane/events-files/changes`.
`agent.file_changed` carries the conversation, turn, path and change type. The
change type is `created`, `modified` or `deleted`. The path accepts non-empty
text, including directory separators. A refusal may
explain why a file could not be published. The server still checks the path
before granting access to any bytes.

`artifactListSchema` accepts at most sixteen reported entries. Only a refusal
can occupy a seventeenth slot. A successful report identifies the file and
its name, size and digest. A refused entry keeps its identifier and reason.

## Verification

[File examples](test/file-events.test.ts) pin the scan warning, refusal,
delivery outcomes, file and screenshot limits and all refusal reasons. The
[Computer fixture](../../../apps/computer/test/installation/record-id-runtime.test.ts)
loads the actual transfer messages copied by the image recipe.
