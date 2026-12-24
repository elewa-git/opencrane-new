# Turn endings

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

[Approval tests](../../models/main/test/approval-turn.test.ts) distinguish
a matching end record from a new message or a replacement turn. Those
changes can invalidate consent independently of the end of a turn.
