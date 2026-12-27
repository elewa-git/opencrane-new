# Routine record definitions

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Routine records](../README.md) › Record definitions


**Checking a saved change to a routine**

Someone creates, pauses or stops a routine → **Check the record's fields and writer** → The event registry accepts or refuses it

A routine runs without anyone watching, so its history must show who set it up, what it may do
and why a run stopped. These definitions give every writer and reader the same names and checks.

## Where it fits

The [event registry](../../main/README.md) collects the definitions. Authz, Budgets, Ops and
Server use the same names when they write or match a routine record.

```mermaid
flowchart LR
  writers["Server and Ops<br/>routine writers"] -.-> records["Routine record definitions"]
  registry["Event registry"] -.-> records
  budgets["Authz and Budgets<br/>access and stops"] -.-> records
  records -.-> envelope["Envelope<br/>shared record fields"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Do the stream, writer and fields match the routine?"} -->|Yes| yesPath["Accept the record"]
  decision -->|No| noPath["Refuse the record"]
```

- Each record belongs to the stream of one routine.
- Only the expected source and actor may save a control, and system stops must name their cause.
- Earlier record formats stay readable during replay.
- A valid record does not show that its writer still has access.

## How to run or test it

```sh
nice -n 10 npm run typecheck -w libs/events/routines/records
nice -n 10 npx vitest run --maxWorkers=1 tests/events/routines/test
```

[Source guide](src/README.md) · [Technical guide](README.robot.md)
