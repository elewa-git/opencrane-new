# Instance command tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Hosted tool instances](../../README.md) › [Main](../README.md) › Instance command tests

**Managing a running hosted tool**

Set up saved run history → **Try member and administrator requests** → Compare the results readers see

Members and administrators should see and change only the tool runs they are allowed to
manage. These tests try refused requests, repeated requests and changes to membership or
ownership. A failure could mean that someone can reach another member's run, or that
repeating a request gives the wrong result.

## What it is responsible for

Verify refusals, repeated requests and changes to membership or ownership.
Use independent examples of the saved events and HTTP results.

## Main files

[Instance tests](mcp-instance.test.ts) exercise member and administrator
commands against an isolated event log.

## How it connects

Developers run these tests when changing instance commands, comparing each result with the
view that other readers receive from an isolated event log.

[Commands](../src/commands.ts) use current permissions and saved history.
The tests compare their results with the projection that other readers see.

## How to run or test it

Follow the [package instructions](../README.md#how-to-run-or-test-it).
