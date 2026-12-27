# Installation migrations

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Background workers](../../README.md) › [Workers and operator commands](../README.md) › Installation migrations

**Upgrading an installation**

Operator chooses an upgrade → **One migration records the missing details** → The service reads the same history

An older installation may lack records that a newer version expects, such as a default
paying group. An operator runs one upgrade here against the chosen silo, which is a single
separate installation. The connection closes even if the upgrade fails.

## What it is responsible for

Read the operator’s settings, require a silo ID and call the domain
migration. Keep the rules for what to record in the library.

## Main files

- [Default payer](migrate-budget-default.ts) passes the configured paying group to Budget.
- [Model grants](migrate-model-grants.ts) applies the existing grant migration.

## How it connects

Budget and Models decide what each migration records, and the running service reads the same
event store afterwards.

[Budget](../../../../libs/budgets/ceilings/README.md) and
[Models](../../../../libs/models/main/README.md) use the same
[event store](../../../../libs/event-store/main/README.md) as the running service.

### Business logic

- A silo ID is required before a migration can run.
- The default payer upgrade passes the configured paying group to Budget.
- The model grants upgrade applies the existing grant migration.

## How to run or test it

Run the startup and migration checks with the [Server test setup](../../../server/README.robot.md).

```sh
nice -n 10 npx vitest run apps/server/test/models/startup/models-main.test.ts -t 'upgrades an existing budget'
```

See the [operator commands](../../package.json) before running a migration.
