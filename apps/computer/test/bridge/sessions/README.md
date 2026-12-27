# Conversation sessions on the bridge

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Bridge connections](../README.md) › Conversation sessions on the bridge

**Checking private conversations**

Start two private sessions → **Try crossing between people** → Check recovery records

Two people can use a shared assistant, and each needs their own private session. These tests
check that a session belongs to the right person and conversation. A failure could let
someone resume another person's work or leave private text in the recovery journal.

## What it is responsible for

Keep each requester's temporary process and initial input separate. Record enough
information to recover the turn without putting private text in the report journal.

## Main files

- [Session examples](../../../../../tests/fixtures/computer/src/examples/session-examples.ts) pin the Codex messages that cross the bridge.
- [Private turn channel](private-turn-channel.test.ts) checks the messages,
  process instructions and reports sent during a private turn.
- [Shared assistant sessions](shared-runtime.test.ts) starts two private sessions
  and confirms that one person cannot resume the other's work.

## How it connects

The tests send real WebSocket messages to the Computer bridge, while test drivers supply
replies without contacting a model provider.

The [Computer bridge](../../../src/bridge/README.md) receives real WebSocket
messages. The test drivers supply replies without contacting a model provider.

## How to run or test it

Run `nice -n 10 npx vitest run apps/computer/test/bridge/sessions/` from the repository root.
