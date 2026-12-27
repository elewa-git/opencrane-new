# Decision audit contract

## Refusal replies

Approver and the Budget receiver import `DecisionRefusal` from
[Gateway protocol](../../protocol/gateway/README.robot.md) for the request ID and
denial headers, the saved reason and the safe reply when an audit fails.
Only a confirmed append may accompany a recorded refusal.

## Identity and timing

Create one `DecisionAudit` per request. Pass the silo's append operation,
the silo ID and a [decision route](../../events/decisions/README.robot.md).
A model reservation may supply a previous request ID before the append.
Use the checked context digest when available. Never add raw prompts,
tool arguments or credential values to the record.

## Save and failure

`record` sets `attempted` before validating the payload. The flag stays true
even when validation fails. The caller uses this to avoid appending a second
refusal after an uncertain outcome. The writer builds `decision.recorded`
through [model-event.ts](../../event-store/main/src/model-event.ts) and
appends conditionally to `decision-${requestId}` at expected sequence zero.
Only `appended` returns the event ID. A saved outcome is historical evidence,
never a reusable authorisation.

## Verification

[The integration tests](test/decision-audit.test.ts) start a temporary NATS
server, verify the stored approval correlation and ensure that a conflicting
write leaves the first event untouched. An invalid reason leaves the stream empty.
