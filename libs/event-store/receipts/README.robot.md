# Event write receipts

## Public result

Import `AppendStatus`, `AppendRefusal` and `AppendRecovery` from
`@opencrane/event-store-receipts`. No NATS client, credentials or clock are needed.
`appended` carries a sequence. Only `conflict` allows a caller to recheck the
original conditions and try a new position. `unavailable` carries the cause.
`rejected` carries `invalid_event` or `duplicate_id`.

Import the type of a refusal reason, a failed attempt or a checked rejection
from `@opencrane/event-store-receipts/types`. These types come from the same
values as the receipt comparisons.

## Recovery

[Event Store](../main/src/append-result.ts) adds a non-enumerable `outcome`.
A matching command yields `duplicate_saved`. After a failed condition, the
store can report later rows, no later rows or an incomplete read. Check
`possiblyPublished` before assuming that an earlier attempt failed.
The detailed result stays out of the serialised receipt.

## Verification

Run `nice -n 10 npx vitest run libs/event-store/receipts/test` for the wire values.
Run the [JetStream cases](../../../tests/integration/event-store/writes/test/append-outcomes.test.ts) for recovery.
