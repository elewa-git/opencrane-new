# Instance command tests

Check which tool runs a member or administrator may see and change.

## What it is responsible for

Verify refusals, repeated requests and changes to membership or ownership.
Use independent examples of the saved events and HTTP results.

## Main files

[Instance tests](mcp-instance.test.ts) exercise member and administrator
commands against an isolated event log.

## How it connects

[Commands](../src/commands.ts) use current permissions and saved history.
The tests compare their results with the projection that other readers see.

## How to run or test it

Follow the [package instructions](../README.md#how-to-run-or-test-it).
