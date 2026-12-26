# Computer report names

Import `ComputerReportType` from `@opencrane/events-conversations-reports`.
The [values](src/computer-report-type.ts) are persisted in conversation events.
Changing a value would affect historical replay.

## Failure reasons

Import `BridgeFailure`, `BridgeFailureReason`, `turnFailureReasons` and
`isBridgeFailureReason` from `@opencrane/events-conversations-reports/failure-reasons`.
Use the guard for the [Computer journal](../../../../apps/computer/src/reports/report-journal.ts).
Use the shorter list for turn failures. An unsupported consent request has
its own report. `model_output_limit` means the model reached its response
length limit. `model_access_refused` means the gateway refused a model
grant after checking the member's other access. Neither reason contains
provider error text.

## Command labels

Import `CommandLabel`, `CommandActivityLabel`, `commandActivityLabels` and
`isCommandActivityLabel` from `@opencrane/events-conversations-reports/command-labels`.
The Computer and the [command event schema](../../main/src/command-activity.ts)
share the same phrases. Use `CommandLabel.Generic` for other commands.
Never include the program, arguments or private file names.

## Native refusals

Import `NativeRequestKind` and `NativeRequestOutcome` from
`@opencrane/events-conversations-reports/native`. The Computer records the
request category and either `declined` or `unsupported`. The
[stored event](../../main/src/native-request.ts) rejects extra fields.
Check [all saved choices](../../main/test/native-request.test.ts) before changing them.

## Who records a start

`agent.turn_started` means the agent reported that work began.
`computer.turn_started` belongs to the computer stream. Only Server can
admit a turn. The [report tests](../../../conversations/reports/test/report-events.test.ts)
reject a Computer trying to send that event.

## Private replies

Import `privateReportEvents` from `@opencrane/events-conversations-reports/private`.
The [definitions](src/private-reports.ts) use the [turn checks](../turns/src/lifecycle.ts)
for `agent.output_lost` and `agent.private_exited`. Both examples include a conversation
and turn identifier. The registry includes them in that order. Import the report names
separately when a caller needs only those values.

## Field checks

The [incoming report schema](../../../conversations/reports/src/computer-report.schema.ts)
checks the sequence and turn identity. The [registry](../../main/src/registry.ts)
selects the data schema saved for each name. A tool completion records
success or failure and may include a duration. It carries no tool output.

## Verification

Run the [package checks](README.md#how-to-run-or-test-it). The tests use
independent examples and check the stream and saved fields for each report.
Run `nice -n 10 npm run check:events` to compare the registry and catalogue.
