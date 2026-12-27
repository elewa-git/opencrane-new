# Memory HTTP test services

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Memory tool fixtures](../README.md) › Memory HTTP test services

**Checking an assistant's private Memory**

Start a Server with temporary data → **Send signed requests from different members** → Compare each reply with the expected result

What a member can do with Memory depends on their rights. This setup gives each group of
tests its own Server, members, facts and keys, including saved input for simulating a crash.
A failure could mean that a member saw or changed the wrong fact, or that a request was
handled incorrectly after a restart.

## What it is responsible for

Create disposable NATS, OpenFGA and PostgreSQL data and a temporary directory for keys.
Give the test members different rights. Close the services and remove the keys at the end.

## Main files

- [Server setup](server.ts) creates the members, stores facts and sends signed requests.
- [Request types](server.types.ts) describe the caller, source references and revision data.
- [Examples](examples.ts) give the expected wire values independently of the production code.
- [Journal fields](journal.ts) preserve the saved input when simulating a crash.

## How it connects

The read, change and maintenance suites share this setup, and each can restart its own
Server without disturbing another suite.

The [read](../../../memory/facts/README.md), [change](../../../memory/changes/README.md) and
[maintenance](../../../memory/maintenance/README.md) suites share the setup. Each suite can
restart its own Server without replacing another suite’s keys or connections.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/{facts,changes,maintenance}
```
