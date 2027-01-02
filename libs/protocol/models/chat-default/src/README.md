# Chat setup checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Default model for chat](../README.md) › Chat setup checks

**Setting up chat for an organisation**

Read the saved default → **Check revision and positions** → Send the switch-on command

Before chat can use managed model calls, setup must know which saved settings the
administrator reviewed. These checks read the current choice, the last pause and the
provider revision. They also check the command that asks for calls to start.

## What it is responsible for

Check the request fields and the saved replies used before enabling calls.

## Main files

- [Chat default](chat-default.ts) checks the current choice, the pause and the
  [command](chat-default.types.ts) that starts managed calls.
- [Setup](setup.ts) checks saved revisions and positions. Its
  [types](setup.types.ts) describe what the setup clients use.

## How it connects

Setup clients use the checked revision and positions to prepare the command for Server.

The [provider records](../../../../events/models/providers/README.md) supply revision checks.
[Settings replies](../../providers/README.md) describe the saved change.

### Business logic

- Saved replies and request fields must pass their checks before they are used to enable
  calls.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/chat-default/test` from the root.
