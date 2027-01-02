# Routine registry tests

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Event registry tests](../README.md) › Routine registry tests


**Checking that saved routines still pass the shared parser**

A definition changes → **Read valid and altered routine records through the registry** → The developer sees any difference

New scheduling is switched off, yet saved routines must still replay. These tests ask the event
parser to read routine records in the way a service would.

## Where it fits

```mermaid
flowchart LR
  tests["Routine registry tests"] -.-> parser["Event parser"]
  tests -.-> records["Routine record definitions"]
  parser -.-> registry["Event registry"]
  registry -.-> records
```

### Business logic

- The registry and the direct checks must accept the same records.
- A record on another routine's stream, or from the wrong writer, must fail.
- Earlier formats must still be accepted.

## How to run or test it

```sh
nice -n 10 npm run typecheck -w tests/events/routines
nice -n 10 npx vitest run --maxWorkers=1 tests/events/routines/test
```

[Test cases](test/README.md) · [Technical guide](README.robot.md)
