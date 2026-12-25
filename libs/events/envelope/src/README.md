# Shared record checks

Read a record without opening a connection to the event log.

## What it is responsible for

Check the common event fields and the data a reader expects.

## Main files

[Envelope](envelope.ts) checks identifiers, the optional principal and report
ordering. [Record types](envelope.types.ts) describe the result of a successful check.
[Payload readers](fields.ts) check individual data fields using
the schema supplied by a caller.

## How it connects

[Shared fields](../../fields/src/fields.ts) check request references and identifiers.
[Definitions](../../definitions/src/definition.types.ts) describes saved data
when a reader has no more specific schema. [Events](../../main/src/parse.ts) supplies the domain validator. This package
uses Zod in memory and does not read the event log.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
