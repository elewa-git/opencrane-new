# Routine dates

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Routine records](../README.md) › Routine dates


**Working out when a routine falls due**

A routine has a daily or weekly schedule → **Calculate the exact time in its time zone** → The caller shows or records the date

A routine set for 02:30 meets two awkward nights each year: one where that time does not exist
and one where it happens twice. This package settles both cases the same way every time.

## Where it fits

Server previews dates for a member. Ops calculates an occurrence when it inspects saved routines.
Neither call starts a routine, and scheduling stays switched off.

```mermaid
flowchart LR
  server["Server<br/>date preview"] -.-> schedule["Routine dates"]
  ops["Ops<br/>routine inspection"] -.-> schedule
  schedule -.-> records["Routine record definitions<br/>schedule fields"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the local time exist on that date?"} -->|Yes| yesPath["Use its earliest instant"]
  decision -->|No| noPath["Report a skipped date"]
```

- A time that happens twice runs at the first of the two.
- The same routine, schedule revision and local date always give the same occurrence id.
- A preview returns future dates only and counts skipped dates.

## How to run or test it

```sh
nice -n 10 npm run typecheck -w libs/events/routines/schedule
nice -n 10 npx vitest run --maxWorkers=1 libs/events/routines/schedule/test
```

[Source guide](src/README.md) · [Tests](test/README.md) · [Technical guide](README.robot.md)
