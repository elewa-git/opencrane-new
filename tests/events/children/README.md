# Child conversation registry tests

## What this is

Check child conversation records against the event registry and the conversation rules.
A child is a separate conversation that starts from a message in a parent conversation.

## Where it fits

These [shared tests](../README.md) run in Vitest. They send saved examples through the
[event parser](../../../libs/events/main/src/parse.ts). The parser uses the
[child conversation checks](../../../libs/events/conversations/children/README.md).
The tests can also call those checks directly.

```mermaid
flowchart LR
  tests["Child conversation tests"] -.-> parser["Event parser"]
  tests -.-> child["Child conversation checks"]
  parser -.-> registry["Event registry"]
  registry -.-> child
```

## What it is responsible for

- Check that the saved record identifies the correct writer, conversation and request.
- Reject private text, late joins, altered references and impossible attempt numbers.
- Preserve the interpretation of older private conversations.

## Processes it handles

The requester asks to start a child. Server records a refusal or confirms that the
first input is ready. Only the requester can retry a saved failure. A later invitation
to the child grants no implied rights in the parent.

The tests run in memory. They start no services and grant no access to a real conversation.

## How to run or test it

Run both checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/test-events-children
nice -n 10 npx vitest run --maxWorkers=1 tests/events/children/test
```

## Where to read more

- [Test cases](test/README.md) lists the records each file covers.
- [Test contracts](README.robot.md) explains how these tests stay independent of services.
- [Child conversation contracts](../../../libs/events/conversations/children/README.robot.md)
  lists the fields required for each step.
