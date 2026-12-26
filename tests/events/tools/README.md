# Tool registry tests

## What this is

Check how the event registry reads tool requests, settings, service starts and dispatch records.
A reader must be able to tell which tool was available, who requested it and what happened
when the agent used it.

## Where it fits

These [shared tests](../README.md) compare the [event registry](../../../libs/events/main/README.md)
with the checks used for [credential release](../../../libs/events/tools/credentials/README.md)
and [dispatch](../../../libs/events/tools/calls/README.md). Vitest runs the examples in memory.

```mermaid
flowchart LR
  tests["Tool registry tests"] -.-> parser["Saved event parser"]
  parser -.-> registry["Event registry"]
  registry -.-> profiles["Computer profiles"]
  registry -.-> credentials["Credential release"]
  registry -.-> calls["Dispatch records"]
  tests -.-> credentials
  tests -.-> calls
```

## What it is responsible for

- Check the author and subject of a tool request or an administrator's answer.
- Reject invalid Computer settings, service observations and incomplete release records.
- Keep older audit records readable without treating them as permission to send a new request.

## Processes it handles

A member asks for a tool. An administrator can select an existing service in response.
A Computer profile records which tools are available. When a tool is used, the registry
distinguishes a start from the eventual outcome, including a result that remains uncertain.

The tests never start a tool service, request credentials or send a call.

## How to run or test it

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/test-events-tools
nice -n 10 npx vitest run --maxWorkers=1 tests/events/tools/test
```

## Where to read more

- [Test cases](test/README.md) links each behaviour to its examples.
- [Record checks](README.robot.md) lists the registry and domain contracts.
- [Computer records](../../../libs/events/computers/main/README.md) explains saved profiles.
