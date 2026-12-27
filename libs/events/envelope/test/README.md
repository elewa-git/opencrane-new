# Envelope examples

Exercise shared record fields with a small, independent payload.

## What it is responsible for

Check a complete record and prove that invalid metadata or data is refused.

## Main files

[Envelope cases](envelope.test.ts) use an independent greeting as the payload.
They cover missing fields, defaults, extra fields and invalid times. The same suite
checks which payload fields a reader can use before and after choosing a schema.

[Saved fields](saved-fields.ts) gives replay tests a copy of a JSON object so they can
change one field without changing the example used by other cases.
Use `damageEventData` on a fresh event to check how a reader handles a missing or
malformed payload after storage.

## How it connects

The cases use the [shared checks](../src/envelope.ts) without loading the event
catalogue or starting NATS. [Conversation checks](../../conversations/main/test/README.md)
test the subject and author on a specific kind of record.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
