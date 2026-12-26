# Computer report names

Import `ComputerReportType` from `@opencrane/events-conversations-reports`.
The [values](src/computer-report-type.ts) are persisted in conversation events.
Changing a value would affect historical replay.

## Journal types

Import `BridgeFailureReason` and `CommandActivityLabel` as types from
[`@opencrane/events-conversations-reports/types`](src/report.types.ts).
They follow the runtime choices below. The [journal](../../../../apps/computer/src/reports/report-journal.types.ts)
uses them after the corresponding field passes its check.

## Failure reasons

Import `BridgeFailure`, `turnFailureReasons` and
`isBridgeFailureReason` from `@opencrane/events-conversations-reports/failure-reasons`.
Use the guard for the [Computer journal](../../../../apps/computer/src/reports/report-journal.ts).
Use the shorter list for turn failures. An unsupported consent request has
its own report. `model_output_limit` means the model reached its response
length limit. `model_access_refused` means the gateway refused a model
grant after checking the member's other access. Neither reason contains
provider error text.

## Command labels

Import `CommandLabel`, `commandActivityLabels` and
`isCommandActivityLabel` from `@opencrane/events-conversations-reports/command-labels`.
The Computer and the [command event schema](../activity/src/command-activity.ts)
share the same phrases. Use `CommandLabel.Generic` for other commands.
Never include the program, arguments or private file names.

## Native refusals

Import `NativeRequestKind` and `NativeRequestOutcome` from
`@opencrane/events-conversations-reports/native`. The Computer records the
request category and either `declined` or `unsupported`. The
[stored event](../activity/src/native-request.ts) rejects extra fields.
Check [all saved choices](../activity/test/native-request.test.ts) before changing them.

## Who records a start

`agent.turn_started` means the agent reported that work began.
`computer.turn_started` belongs to the computer stream. Only Server can
admit a turn. The [report tests](../../../conversations/reports/test/report-events.test.ts)
reject a Computer trying to send that event.

## Private replies

Use `ComputerReportType.OutputLost` when part of the reply was lost and
`ComputerReportType.PrivateExited` when the private process exited.
[Activity](../activity/README.robot.md#private-replies) defines both saved records.

## Field checks

The [incoming report schema](../../../conversations/reports/src/computer-report.schema.ts)
checks the sequence and turn identity. The [registry](../../main/src/registry.ts)
selects the data schema saved for each name. A tool completion records
success or failure and may include a duration. It carries no tool output.

## Verification

Run the [package checks](README.md#how-to-run-or-test-it). The tests use
independent examples and check the stream and saved fields for each report.
Run `nice -n 10 npm run check:events` to compare the registry and catalogue.
