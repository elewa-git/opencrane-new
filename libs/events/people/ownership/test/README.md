# Ownership examples

Older appointments and new confirmations must both survive replay.

## What it is responsible for

Check record names, stream names, required fields and the formats of earlier appointments.

## Main files

[Ownership tests](ownership.test.ts) use saved examples independent of the event definitions.

## How it connects

The tests load the [ownership checks](../src/ownership.ts) in memory.
The [Protocol tests](../../../../protocol/people/ownership/test/README.md) cover response fields.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/people/ownership/test` from the root.
