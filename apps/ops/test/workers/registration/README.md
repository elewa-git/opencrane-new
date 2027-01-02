# Dispatcher registration checks

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Background workers](../../../README.md) › [Background worker tests](../../README.md) › [Worker startup and recovery fixtures](../README.md) › Dispatcher registration checks

**Setting up a private installation**

Start a private installation → **Compare the saved job list** → Upgrade the list when needed

A private installation keeps a saved list of the jobs its dispatcher may run. These tests
check that the list stays unchanged until an operator upgrades it. They also check that
connection cleanup is offered only when the service has been told where to find its private
credentials.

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

When the private dispatcher starts, it registers the jobs it can run. The installation test
then reads the saved list back from a disposable database.

The [private dispatcher](../../../../../infra/dev-stack/private-dispatcher.ts)
uses [Handlers](../../../../../libs/handlers/main/README.md) to register jobs.
The installation test reads the saved list from a disposable database.

## How to run or test it

With the [Ops test services](../../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/workers/registration/`.
