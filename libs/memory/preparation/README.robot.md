# Private preparation contract

## Eligible nights

Only the scheduler (`opencrane-nightly`) can request preparation. The
[maintenance contract](../../events/memory/records/src/memory.ts) accepts a saved `due`
request or one held for `qualification_blocked`. Ignore a completed review
or a result written by the worker. Neither may trigger a second preparation.

## Request and response

The [worker reaction](src/handler.ts) in `@opencrane/memory-preparation/handler` sends
`POST /maintenance/prepare` to `GATEWAY_MAINTENANCE_URL`. The worker waits up
to 10 seconds. [The reader](../../models/decision-request/README.md) limits
requests to one mebibyte and requires valid UTF-8 and lossless JSON.
Only `scopeId` and `nightId` are allowed. Both use the Events record id schema.

[Agent Gateway](../../../apps/agent-gateway/README.robot.md#nightly-memory-preparation)
supplies the callback. It checks the writer lease before asking Memory to read
the original night. The callback returns a receipt. The listener returns `{}`
with 200 for prepared, refused or pending outcomes. It returns `{}` with 503
for invalid input, an exception or an unconfirmed outcome. Other requests
return 404. The operation cannot start a turn.

## Verification

Run the [worker test](../../../apps/ops/test/memory/maintenance/memory-prepare.test.ts)
for a saved night, invalid identifiers, extra fields and an uncertain result.
The [Approver test](../../../apps/approver/test/decision-listener.test.ts)
checks that this request cannot use the permission port.
