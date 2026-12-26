# Installation migrations

Run one upgrade against the selected silo's event store and close the
connection even if the upgrade fails.

## What it is responsible for

Read the operator’s settings, require a silo ID and call the domain
migration. Keep the rules for what to record in the library.

## Main files

- [Default payer](migrate-budget-default.ts) passes the configured paying group to Budget.
- [Model grants](migrate-model-grants.ts) applies the existing grant migration.

## How it connects

[Budget](../../../../libs/budgets/ceilings/README.md) and
[Models](../../../../libs/models/main/README.md) use the same
[event store](../../../../libs/event-store/main/README.md) as the running service.

## How to run or test it

Run the startup and migration checks with the [Server test setup](../../../server/README.robot.md).

```sh
nice -n 10 npx vitest run apps/server/test/models/startup/models-main.test.ts -t 'upgrades an existing budget'
```

See the [operator commands](../../package.json) before running a migration.
