# Saved tool calls

## Read order

Use `readOriginalCallStatus` through `@opencrane/tools`.
The [reader](src/original-call-status.ts) accepts a deadline or
`ActivityReadOptions`, with a ten-second default. It reads the approval,
then the decision stream for each valid permit id, then the turn activity.
A missing or mismatched observation leaves that attempt without a proven outcome.
[Models](../../models/main/src/index.ts) supplies the approval and activity reads,
the shared invalidation rule, read options and timestamp conversion.

The [route](../../../apps/server/src/chat/approvals.ts) checks current access
even after a failed history read. Only the original requester may see the
result, in the same conversation and within their permitted history.
Only then does Server ask the [computer](../../../apps/server/src/chat/bridge-retained-call.ts)
for a `RetainedCall`. A status read appends no event.

## Retry conditions

A cancelled, denied or expired approval, a later invalidation, an ended
turn or a replacement computer produces `ended`.
For `eligible`, the approval must be `outcome_unknown` with exactly one attempt.
The matching decision and dispatch record must prove `not_dispatched` with
`connection_refused` or `adapter_dispatch_refused`.

The computer reply must name the same approval, conversation, turn, call,
server, connection, tool, computer and generation. Its expiry must be in the
future and no more than five seconds away. Missing proof leaves retry `unknown`.
The [bridge](../../../apps/server/src/chat/bridge-approvals.ts) separately checks
the saved retry before waking a waiting call.

## Tests

Use the local PostgreSQL, NATS and OpenFGA test fixtures.
[Route tests](../../../apps/server/test/approvals.test.ts) check lost access,
a different recorded call, a missing decision and a retry across two tabs.
[Bridge tests](../../../apps/server/test/bridge-approvals.test.ts) cover
replacement computers and unproved dispatch outcomes.
[Retained calls](../../../apps/server/test/bridge-retained-call.test.ts)
check the computer generation.
