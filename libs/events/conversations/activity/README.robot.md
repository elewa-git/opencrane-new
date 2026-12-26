# Conversation activity contracts

## Command reports

Import `agentCommandRanDataSchema` and `commandActivityLabelSchema` from
[`@opencrane/events-conversations-activity/command-activity`](src/command-activity.ts).
A record needs a conversation ID, turn ID, command digest and integer exit code
between 0 and 255. The optional label must be one of the
[reviewed phrases](../reports/src/command-activity-label.ts).
A saved view has one field, `preview`, containing at most 32,768 characters.
[Incoming reports](../../../conversations/reports/README.robot.md) apply their
own shorter limit before Server saves a record.

## Tool activity

Use `agentToolCallStartedDataSchema` and `agentToolCallFinishedDataSchema` from
[`@opencrane/events-conversations-activity/tool-activity`](src/tool-activity.ts).
The start contains identifiers and the tool name. A finish adds the outcome
and may include a duration in whole milliseconds. The separate
`agentNativeConsentRefusedDataSchema` records an unsupported consent request
by identifier. It grants no permission to run that call.

## Native refusals

Use `agentNativeRequestRefusedDataSchema` from
[`@opencrane/events-conversations-activity/native-request`](src/native-request.ts).
It requires conversation and turn IDs, a [request ID](../../tools/calls/src/tool-call.ts),
a [request kind and refusal outcome](../reports/src/native.ts). The only outcomes
are `declined` and `unsupported`. Reject extra fields, including the original arguments.
[Examples](test/native-request.test.ts) pin the independently chosen wire values.

## Private replies

Import `privateReportEvents` from
[`@opencrane/events-conversations-activity/private`](src/private-reports.ts).
Register `agent.output_lost` before `agent.private_exited` in catalogue order.
The [turn checks](../turns/src/lifecycle.ts) require a conversation and turn ID
in both records. Neither record carries the missing text or admits a new turn.

## Verification

Run the [package checks](README.md#how-to-run-or-test-it). The security tests
reject command arguments and raw output. The report tests check that the event
registry accepts the fields Server saves.
