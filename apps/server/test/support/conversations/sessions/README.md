# Direct and side conversation fixtures

Prepare conversations whose membership can change while a request is running.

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

The [side conversation tests](../../../conversations/children/README.md) check the
HTTP replies. These fixtures supply NATS, PostgreSQL and OpenFGA for each test.

## How to run or test it

From the repository root with Docker available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/direct-chat-http.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/direct \
  apps/server/test/conversations/children/requests/child-summon.test.ts
```
