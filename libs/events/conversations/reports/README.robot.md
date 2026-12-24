# Computer report names

Import `ComputerReportType` from `@opencrane/events-conversations-reports`.
The [values](src/computer-report-type.ts) are persisted in conversation events.
Changing a value would affect historical replay.

## Who records a start

`agent.turn_started` means the agent reported that work began.
`computer.turn_started` belongs to the computer stream. Only Server can
admit a turn. The [report tests](../../../../apps/server/test/report-events.test.ts)
reject a Computer trying to send that event.

## Field checks

The [incoming report schema](../../../conversations/main/src/turns/computer-report.schema.ts)
checks the sequence and turn identity. The [registry](../../main/src/registry.ts)
selects the data schema saved for each name. A tool completion records
success or failure and may include a duration. It carries no tool output.

## Verification

Run the [package checks](README.md#how-to-run-or-test-it). The tests use
independent examples and check the stream and saved fields for each report.
Run `nice -n 10 npm run check:events` to compare the registry and catalogue.
