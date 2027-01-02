# Child conversation registry tests

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Event registry tests](../README.md) › Child conversation registry tests

**Starting a child conversation**

Ask for a child from a parent message → **Check the request and its outcome** → Invite someone to the child

## What this is

A person can start a separate child conversation from a message in a parent conversation.
The saved records must show who asked, where the child came from and whether it became
ready. These tests check that history so a later reader can rely on it.

## Where it fits

Developers run saved examples through the public event parser, and a failure shows that a
false record could be accepted or a valid one refused.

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

### Business logic

- Server records either a refusal or confirmation that the first input is ready.
- Only the requester can retry a saved failure, and impossible attempt numbers are rejected.
- An invitation to the child grants no implied rights in the parent.
- Private text, late joins and altered references are rejected, while older private
  conversations keep their original meaning.
- The tests run in memory and grant no access to a real conversation.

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
