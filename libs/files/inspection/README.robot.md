# File inspection contracts

Import `inspectFile` from `@opencrane/files-inspection/format` only in the worker.
Pass the original name, a Buffer, a new counter with zero bytes and parts, and
depth zero. Await the recognised MIME type. Import `inspectionReason` and
`InspectionRefusal` separately from `@opencrane/files-inspection/refusal` to
handle the result without loading the Office parsers.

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

The SVG and Office readers check one level of XML at a time. Before accepting
a relationship, [the link reader](src/office-relationships.ts) resolves its
namespace and checks each attribute as text. Only external hyperlinks using
HTTP, HTTPS or email are allowed. Embedded objects and macros still cause a
refusal even when their names are escaped in metadata.

For a plain text upload the parser checks each decoded character in turn.
Building an array of every character can exhaust the worker on a 20 MiB
report. The [large text tests](../../../apps/server/test/inspection/plain-text.test.ts)
exercise that limit with valid Unicode and a control character in the last byte.

The worker sends a fixed reason in the error cause. [inspectionReason](src/inspection-refusal.ts)
accepts an Error and checks the code against
[the document refusals](../../events/files/src/file-event-type.ts). A missing or
unrecognised cause means `invalid_file`. Use the same fallback when a worker
rejects with a value other than an Error. The scanner reports virus detections
separately. See the
[upload API](../../../docs/architecture/upload-api.md) for the public codes and
[server checks](../../../apps/server/test/files/requests/file-reasons.test.ts) for examples.
