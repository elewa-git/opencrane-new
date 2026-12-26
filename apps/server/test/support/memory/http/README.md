# Memory HTTP test services

Start an isolated Server for each suite that checks a member’s Memory requests.

## What it is responsible for

Create disposable NATS, OpenFGA and PostgreSQL data and a temporary directory for keys.
Give the test members different rights. Close the services and remove the keys at the end.

## Main files

- [Server setup](server.ts) creates the members, stores facts and sends signed requests.
- [Request types](server.types.ts) describe the caller, source references and revision data.
- [Examples](examples.ts) give the expected wire values independently of the production code.
- [Journal fields](journal.ts) preserve the saved input when simulating a crash.

## How it connects

The [read](../../../memory/facts/README.md), [change](../../../memory/changes/README.md) and
[maintenance](../../../memory/maintenance/README.md) suites share the setup. Each suite can
restart its own Server without replacing another suite’s keys or connections.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/{facts,changes,maintenance}
```
