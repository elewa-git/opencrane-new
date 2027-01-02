# Memory registry tests

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Event registry tests](../README.md) › Memory registry tests

**Correcting or forgetting a saved fact**

Ask to correct or forget a fact → **Check the saved change** → Read the cleanup result

## What this is

People can correct something OpenCrane remembers or ask for it to be forgotten. Another
service must be able to follow that change later without seeing the original text. These
tests check that the record points to the right fact and keeps private content out.

## Where it fits

Developers run the examples through the event parser as a service would during replay, then
check that the saved context reader can use the registry's example.

These [shared tests](../README.md) run in Vitest. They ask the
[event parser](../../../libs/events/main/src/parse.ts) to read examples as a
service would during replay. They also check that the [saved context reader](../../../libs/events/memory/context/README.md)
can read the example in the registry.

```mermaid
flowchart LR
  tests["Memory tests"] -.-> parser["Event parser"]
  tests -.-> registry["Event registry"]
  tests -.-> context["Saved context reader"]
  parser -.-> registry
  registry -.-> records["Memory records"]
  registry -.-> context
```

### Business logic

- A correction keeps the previous revision and its replacement together. A change that
  refers to a different fact, owner or conversation must fail.
- A cleanup result may say that the work completed or was unavailable. Raw errors, private
  text and keys are refused.
- Current and earlier correction and removal records are both accepted.
- The nightly review cap must stay at 100 euro cents.

## What it is responsible for

- Accept current and earlier correction and removal records.
- Refuse changes that refer to a different fact, owner or conversation.
- Keep private text and keys out of cleanup records.
- Check that the nightly review cap stays at 100 euro cents.

## Processes it handles

**A person corrects a fact.** The examples keep the prior revision and the
replacement together. A change to a different fact must fail.

**A worker reports cleanup.** A saved result can say that cleanup completed
or was unavailable. A raw error must never pass replay in place of that result.

## How to run or test it

Run from the repository root. The tests use saved examples and need no running
services or private data.

```sh
nice -n 10 npm run typecheck -w @opencrane/test-events-memory
nice -n 10 npx vitest run --maxWorkers=1 tests/events/memory/test
```

## Where to read more

- [Test cases](test/README.md) lists the examples in each file.
- [Replay contracts](README.robot.md) describes the checks on each record.
- [Memory event names](../../../libs/events/memory/changes/README.md) identifies each change.
