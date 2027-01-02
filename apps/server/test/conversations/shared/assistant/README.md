# Shared assistant fixtures

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Conversation tests](../../README.md) › [Shared assistant tests](../README.md) › Shared assistant fixtures

**Sharing an assistant with a group**

Create two test members → **Set up a group assistant** → Check each member's access

Access tests for a shared assistant need a small organisation whose saved history lasts
between requests. This setup provides two members and a group assistant, so a retry can see
earlier results. It also checks that refusing one member's turn leaves the assistant's
Computer connected for the other member.

## What it is responsible for

Start a test organisation with two members and a group assistant. Keep the same
saved history throughout the suite so a retry can see what an earlier call saved.

## Main files

- [Saved examples](../../examples.ts) pin the expected wire values separately from the Server code.
- [Setup](setup.ts) starts and stops the services and builds authenticated requests.
- [Bridge](bridge.ts) checks that refusing one turn leaves the Computer connected
  for another member.

## How it connects

The shared assistant test suite uses this setup to check who can start work, who pays and
whether private sessions stay separate.

The test suite registers the cases and controls their order. It uses disposable
NATS, PostgreSQL and OpenFGA instances. The bridge fixture connects to a local
Computer test server through WebSocket.

<details>
<summary>Technical details</summary>

[The Server suite](../shared-assistant.test.ts) checks whether each group member
can start work, use the right payer and keep a private session separate.

</details>

## How to run or test it

With Docker available, run the suite from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/shared/shared-assistant.test.ts
```
