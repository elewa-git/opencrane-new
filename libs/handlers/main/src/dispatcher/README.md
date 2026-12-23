# Choosing background jobs

The dispatcher and upgrade command need the same ordered list of enabled reactions.

## What it is responsible for

Select the reactions that the current settings enable. The worker supplies the implementations.

Define the inputs and result of a hosted image scan so TypeScript checks both sides.

## Main files

- [dispatcher-handlers.ts](dispatcher-handlers.ts) selects the names from the supplied settings.
- [scan.ts](scan.ts) describes the function that checks one hosted image.

## How it connects

[Ops](../../../../../apps/ops/README.md) uses the list at startup, when sizing the queue
connections and during upgrades. [Development startup](../../../../../infra/dev-stack/README.md)
checks the same list before starting the apps. Ops passes the current attempt and settings
to the [image worker](../../../../../infra/clamav/README.md).

## How to run or test it

Run the selection tests from the repository root.

```sh
nice -n 10 npx vitest run libs/handlers/main/test/dispatcher-handlers.test.ts
nice -n 10 npm run typecheck -w libs/handlers/main -w apps/ops
```
