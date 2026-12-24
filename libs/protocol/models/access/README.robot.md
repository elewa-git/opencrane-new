# Model access contracts

Import [the validators](src/model-access.ts) from `@opencrane/protocol-models-access`.
Import `ModelAccessResponse` and `ModelAccessCandidatesResponse` from
`@opencrane/protocol-models-access/types`. Both [types](src/model-access.types.ts)
come from the reply validators.
The [grant examples](test/model-access.test.ts) cover the command, receipt and
progress fields used by the browser.

## Grants and candidates

Model access reads use `modelAccessResponseSchema` and
`modelAccessCandidatesResponseSchema`. A grant response carries at most 100 rows
and an exact `grantTotal`; it does not repeat the grant rows inside explanations.
Grant rows name the grantee kind, safe display name, source, latest event and
whether the content table has applied it. Personal assistant names use the owner's
display name and the words `personal assistant`.
The response keeps provider binding, enabled-model, key and verification facts as
`not_available_yet` until those event-backed records are available.
Candidate reads require a kind and use an optional id cursor and a limit from 1 to
100. Group candidates include only the count of current joined members.

Model and integration grants use [the same recipient check](../../../events/grants/src/recipients.ts)
as the recorded grant. A search takes one recipient kind at a time.
The editor and member reviews share the source of access, which can be
`direct`, `group` or `assistant`. The saved change requires exactly the
[content and permission updates](../../record/receipts/src/progress.ts).
Model grant writes use `modelAccessCommandSchema` and return
`modelAccessReceiptSchema`. The [HTTP contract](../../../../apps/server/README.robot.md#model-grant-changes)
defines permission checks, conflicts and recovery. The editor uses
`modelAccessWriteReplySchema` to read a complete receipt or just the status
and optional refusal reason. An incomplete receipt cannot confirm a change,
even when it reports `appended`. Match the operation, command and model before
checking whether the saved grant has been applied.
