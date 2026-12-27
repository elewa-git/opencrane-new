# Envelope examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Event envelope](../README.md) › Envelope examples

**Recording changes in OpenCrane**

Build a small example record → **Damage or omit a field** → Confirm the reader's response

Every saved change relies on the same outer details, so a mistake there could affect many
readers. These tests wrap a simple greeting in a complete record. They then try missing
fields, defaults, extra fields and invalid times.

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

### Business logic

- A failed refusal test means a record with invalid details or data could be accepted.
- A failed test of the greeting's data means readers could use fields before checking them,
  or lose access to fields they have checked.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
