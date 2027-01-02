# Stopping a turn

## Assistant sessions and permanent refusals

Import `agentSessionData` from `@opencrane/conversations-turns/agent-session`.
Pass the creation payload from the saved conversation. An older assistant chat
can lack a mode. A valid direct or group chat raises `ReportRejected`. Malformed
creation data raises the original schema error.

Use `ReportRejected` from `@opencrane/conversations-turns/report-rejected`
in the [bridge](../../../apps/server/src/chat/bridge.ts), turn admission and
[Computer lifecycle](../../computers/lifecycle/src/turns.ts). All callers need
the same constructor so a permanent refusal is recognised with `instanceof`.
[Session cases](../../../apps/server/test/conversations/turns/session-reports.test.ts)
check refusal and replay behaviour.

## Write order

Import `chatWrite` and `ChatWriteKind` from `@opencrane/conversations-turns/write-priority`.
Use `ChatWriteKind.Stop` for a member's request to stop a reply and
`ChatWriteKind.Report` when the Computer sends a report.
Pass the same store object and conversation subject to the Stop and report
writers. Stop waits for active reports on that pair. Reports wait for any
pending Stop requests. Neither operation waits for another store or subject.
The writer returns the callback's result or propagates its error. In either
case it releases waiting operations. The order applies inside one process.
Event Store still checks the expected stream position on each write.

[Priority tests](test/write-priority.test.ts) check failed writes in both
directions, ordering during an active report and independent progress in
other conversations and stores.

## Calling the check

Import `closesDecisionTurn` and `turnIdSchema` directly from
`@opencrane/conversations-turns`. Pass an already selected event from
the correct silo and conversation. The function checks one event and
does no I/O.

## Event identity

Only `agent.turn_completed`, `agent.turn_failed` and `agent.turn_stop_requested`
can close a turn. A missing or non-string `turnId` in these records raises
a validation error. The comparison is exact. Other events return false
without reading their payload.

## Approval checks

[Approval tests](../../tools/approval-withdrawal/test/approval-turn.test.ts) distinguish
a matching end record from a new message or a replacement turn. Those
changes can invalidate consent independently of the end of a turn.
