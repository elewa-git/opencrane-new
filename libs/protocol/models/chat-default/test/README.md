# Switch-on examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Default model for chat](../README.md) › Switch-on examples

**Setting up chat for an organisation**

Build a switch-on example → **Check its revision and positions** → Correct any wrong result

A newly saved provider may have no earlier pause, so zero can be a valid pause position.
These examples check that case alongside other boundary values and commands meant for
another operation. A failure could mean that a valid first setup is refused, or that the
wrong kind of command is accepted.

## What it is responsible for

Check boundary values and refuse commands for another operation.

## Main files

[Command tests](provider-switch-on-command.test.ts) check the saved revision and both positions.

## How it connects

Maintainers run the examples against the request validator, which shares its command ID
check with Events, and no live provider is needed.

The [request validator](../src/chat-default.ts) shares the command ID check with Events.
The examples require no live provider.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/chat-default/test` at the root.
