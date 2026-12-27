# Ownership examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [People events](../../README.md) › [Ownership records](../README.md) › Ownership examples

**Appointing an organisation owner**

Load a saved appointment → **Run the ownership checks** → Compare the result

Owners appointed under earlier rules must still appear correctly when the history is read
again. These tests check old appointments and newer confirmations against examples kept
apart from the definitions. A failure could mean that an older appointment is unreadable, or
that a record name, stream name or required field has changed.

## What it is responsible for

Check record names, stream names, required fields and the formats of earlier appointments.

## Main files

[Ownership tests](ownership.test.ts) use saved examples independent of the event definitions.

## How it connects

The tests load the [ownership checks](../src/ownership.ts) in memory.
The [Protocol tests](../../../../protocol/people/ownership/test/README.md) cover response fields.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/people/ownership/test` from the root.
