# Computer report contract

## Input and caller responsibilities

Parse the original frame with `reportSchema` from
`@opencrane/conversations-reports/schema`. Use `ComputerReport` from
`@opencrane/conversations-reports/types` only after parsing. Server still
checks the conversation, assigned assistant, sequence and turn. A report
cannot create a binding or authorise a new turn.

Use the [turn contracts](../../events/conversations/turns/README.md) for the execution
mode, sharing restriction, native completion value and plain text format.
Only the Computer report reader supplies the default reason for an older
failure. A saved failure must already have a reason.
[Activity](../../events/conversations/activity/README.robot.md) checks the command
label against the same list used for saved commands. It also checks the fields
of a refused native request.

Keep the field order of `existingReportSchema`. A replay compares a digest
with the earlier report, so reordering the parsed fields can invalidate
a retry. `sequence` is a positive integer. When present, `previousSequence`
is a non-negative integer. The text limit is 128,000 characters and also
applies when Server combines adjacent reports. A command preview, if sent,
has between 1 and 16,384 characters.

## Saved fields

Use `reportData` from `@opencrane/conversations-reports` with the verified
assistant ID. It selects fields for the matching conversation event.
A failed turn without a reason retains the original `bridge_interrupted`
default. Server controls access and appends the event.

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/conversations/reports/test/`.
The [wire examples](test/report-events.test.ts) check every saved payload
against its event definition and reject the separate Computer admission event.
