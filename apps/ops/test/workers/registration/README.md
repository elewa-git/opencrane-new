# Dispatcher registration checks

Check which jobs a private installation can run when the dispatcher starts
with a new or an existing list of handlers.

## What it is responsible for

Keep a saved list of handlers intact until the operator upgrades it.
Check the connection cleanup job is only available when the service
knows where to find its private credentials.

## Main files

- [Private installation](private-manifest.test.ts) checks the first start
  and the upgrade required when a saved list differs.
- [Connection cleanup](connection-cleanup.test.ts) checks a missing,
  blank or configured custody file setting.

## How it connects

The [private dispatcher](../../../../../infra/dev-stack/private-dispatcher.ts)
uses [Handlers](../../../../../libs/handlers/main/README.md) to register jobs.
The installation test reads the saved list from a disposable database.

## How to run or test it

With the [Ops test services](../../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/workers/registration/`.
