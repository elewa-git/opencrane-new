# Switch-on examples

A positive revision can have zero as the position of the last pause.

## What it is responsible for

Check boundary values and refuse commands for another operation.

## Main files

[Command tests](provider-switch-on-command.test.ts) check the saved revision and both positions.

## How it connects

The [request validator](../src/chat-default.ts) shares the command ID check with Events.
The examples require no live provider.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/chat-default/test` at the root.
