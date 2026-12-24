# History supplied with a new turn

## Input

Callers check access and pass the saved rows of one conversation in order.
Pass the saved message that requested this turn separately. Both readers
exclude the current message and return `undefined` if no earlier request qualifies.

## Private sessions

Use `privateContext` from `@opencrane/conversations-context/private` with
the requester's member ID. Require the same human author, an earlier sequence
and a different message ID. Associate completed replies by turn ID even
when they follow the current message. After reading the whole input, remove
the replies to every turn with recorded Memory. The reader never needs
the contents of those memories.

## Shared discussions

Use `sharedContext` from `@opencrane/conversations-context/shared`. Include
human messages and completed replies only in plain text or Markdown.
Stop at the first saved start for the current message. Treat a failed or
stopped shared turn, or a gap in output, as incomplete.

## Invalid events

Use [Event fields](../../events/envelope/src/fields.ts) to check that a record
has string keys. The private reader treats absent values, arrays and scalar
payloads as missing fields. The shared reader rejects them. Turn history
reports which context is unavailable and keeps the original error as its cause.

## Size and order

Each reader starts with the newest eligible request. Use
[includeExchange](src/exchanges.ts) for a request that passed the reader's
audience checks. Keep the complete
JSON result within 24 KiB in UTF-8, including the count of omitted exchanges.
Stop at the first exchange that cannot fit. Return the selected exchanges
in chronological order. An incomplete exchange carries only its timestamp
and the outcome `not_completed`.

Use [the private cases](test/private-context.test.ts) and
[the shared replay cases](../../../apps/server/test/conversations/shared/shared-child-reports.test.ts).
