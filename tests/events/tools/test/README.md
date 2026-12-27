# Saved tool examples

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Event registry tests](../../README.md) › [Tool registry tests](../README.md) › Saved tool examples

**Giving an assistant a tool**

Save a tool request or call → **Test its author and details** → Read the tool's history

OpenCrane saves records when someone requests a tool, when its credentials are released and
when an assistant calls it. These examples check that the registry, the parser and the tool
checks read those records in the same way. A failure could mean that the wrong author or an
incomplete credential release is accepted.

## What it is responsible for

Check saved records and their authors without giving the tests access to real credentials.

## Main files

- [Tool requests](addon-requests.test.ts) checks request subjects, actors and text.
- [Computer settings](toolset.test.ts) checks saved software and built-in tool choices.
- [Service starts](mcp-instance.test.ts) checks the access generation and who can report a change.
- [Credential release](credential-release.test.ts) checks personal, company and legacy records.
- [Dispatch](remote-dispatch.test.ts) checks admission, starts and outcomes for local and remote calls.

## How it connects

The tests read definitions through the event registry and compare them with the public tool
checks, without access to real credentials.

The tests read definitions through the [event registry](../../../../libs/events/main/README.md)
and compare them with the public checks supplied by [Tools](../../../../libs/events/tools/README.md).

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/tools/test`.
The [suite guide](../README.md) lists its type check.
