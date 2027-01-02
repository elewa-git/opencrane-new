# Shared record checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Event envelope](../README.md) › Shared record checks

**Recording changes in OpenCrane**

Receive a saved record → **Check its common fields** → Pass its data to the reader

Someone reading a saved change first needs to trust its basic details, such as when it
happened. These source files check those details and the data the reader expects. The work
happens in memory, without contacting the event log.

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

### Business logic

```mermaid
flowchart TD
  decision{"Does the reader know the expected format?"} -->|Yes| yesPath["Check the expected fields"]
  decision -->|No| noPath["Use the general description"]
```

- Identifiers and the order of earlier reports must be valid, and details of the person or
  process are checked when supplied.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
