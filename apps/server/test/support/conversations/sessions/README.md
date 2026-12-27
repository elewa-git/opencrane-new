# Direct and side conversation fixtures

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Conversation fixtures](../README.md) › Direct and side conversation fixtures

**Testing conversations**

Create a direct chat → **Start a side conversation** → Replay earlier access decisions

Colleagues can talk directly or start a side conversation from an existing message. These
helpers record who joined, who may speak to the assistant and which message authorised the
new conversation. A failure in the tests could mean that an outsider gained access, or that
an old decision gave a different answer when replayed.

## What it is responsible for

Record who joined a conversation, who can speak to an assistant and which
message authorised the start of a side conversation. Keep the original
positions available so tests can replay old access decisions.

## Main files

- [Direct chat](direct-fixture.ts) sets up two colleagues and an owner outside their chat.
- [Side chat](child-fixture.ts) saves the parent and its initial participants.
  [Session options](child-fixture.types.ts) select whether the source message exists.
- [Assistant request](child-summon.ts) creates a signed request and can restart Server.

## How it connects

Side conversation tests change membership while a request is running, then check the reply
that Server returns to the caller.

The [side conversation tests](../../../conversations/children/README.md) check the
HTTP replies. These fixtures supply NATS, PostgreSQL and OpenFGA for each test.

## How to run or test it

From the repository root with Docker available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/direct \
  apps/server/test/conversations/children/requests/child-summon.test.ts
```
