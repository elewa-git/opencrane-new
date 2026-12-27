# Choosing background jobs

The dispatcher and upgrade command need the same ordered list of enabled reactions.

## What it is responsible for

Select the reactions that the current settings enable. The worker supplies the implementations.

## Main files

- [dispatcher-handlers.ts](dispatcher-handlers.ts) selects the names from the supplied settings.

## How it connects

[Ops](../../../../apps/ops/README.md) uses the list at startup, when sizing the queue
connections and during upgrades. [Development startup](../../../../infra/dev-stack/README.md)
checks the same list before starting the apps.

## How to run or test it

Run the selection tests from the repository root.

```sh
nice -n 10 npx vitest run libs/handlers/selection/test/dispatcher-handlers.test.ts
nice -n 10 npm run typecheck -w libs/handlers/selection -w apps/ops
```
