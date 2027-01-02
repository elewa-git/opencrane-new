# Event envelope contract

## Metadata

The lifecycle worker writes `EventSource.Lifecycle` with `PrincipalKind.System`
and `computerLifecyclePrincipal`. The welcome command and its completion worker
both check these fields before trusting a personal assistant assignment.
The Memory installer uses `EventSource.Installation` with a system principal.
The Memory cleanup worker records `EventSource.Worker` as the event source
and the system principal id. Keep the worker identity distinct from Ops.

Use `import type` from [`@opencrane/events-envelope/types`](src/envelope.types.ts)
for `CorrelationIds`, `Principal` and `EventEnvelope`. The supplied data validator
determines the payload type after a successful parse. An envelope without a
specific validator exposes [EventPayload](../definitions/src/definition.types.ts).
Use `EventInput<Payload>` when checking data received before validation. Its
metadata is already checked. Its data can still be malformed. Pass that data
to the reader's schema before using individual fields.

Import the [validators](src/envelope.ts) from `@opencrane/events-envelope`.
`eventEnvelopeSchema` checks one strict object. The id, type, source, subject and
silo are non-empty strings. The time is an ISO date and time with a time zone.
The optional command id keeps earlier records readable.

The optional principal has a non-empty id and one of the kinds `human`, `agent`
or `system`. Use `PrincipalKind` when comparing those values. The validator also
keeps its lower-case enum keys for existing readers.
The correlation object defaults to an empty object. It can identify
the request, conversation, turn, permit, reservation or approval.
The [request reference](../fields/README.robot.md#request-references) allows dots and
colons. Each other identifier need only be a non-empty string.
`EventSource` names Server, Ops, Models and the Computer bridge.
Records from other writers still parse.

Use `isModelsWorker` only for changes that require the Models worker.
The source and principal id must both be `models`, and the principal kind
must be `system`. The reader still checks the event type, silo, subject and
the operation that the change belongs to. Matching the writer grants no permission.

## Computer reports

The optional report records a Computer id, a positive sequence number and
a digest of 64 lower-case hexadecimal characters. If earlier receipts are
present, there must be one to 63. Their positive sequence numbers must
increase strictly and stay below the current number.

## Reading saved data

`eventEnvelopeSchema` checks the data with the validator supplied by its caller.
Use the [catalogue parser](../main/src/parse.ts) to select it by event type.
Import [`data` and `readEventFields`](src/fields.ts) from
`@opencrane/events-envelope/fields`. Both require an object with string keys. A malformed
container throws. `data` copies enumerable fields, preserving their original value
types and nested references. A non-enumerable key can be absent from the copy.
For a valid container, `readEventFields` returns the supplied
schema's parse result. Every call reads the current payload afresh.
[Reader tests](test/envelope.test.ts) check the copied fields and the output
types of the selected schema.

## Replay fixtures

Import `savedEventFields` from `@opencrane/events-envelope/testing` in tests. It checks a
saved JSON object and copies its nested fields. Keep production checks on the
event's own schema. The fixture intentionally permits edits that make an event
invalid for its type.

Use `damageEventData` from `@opencrane/events-envelope/testing` to test
how a reader responds to a missing object in saved history. It replaces the
payload on the supplied test event. Pass a fresh copy. Keep these events out
of the normal writer and the shared catalogue examples.
