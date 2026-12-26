# Request and response fixtures

Share small examples across request tests.

## What it is responsible for

Supply small request examples, a refused file and a check for object responses shared by
HTTP tests.

## Main files

- [write-route-body.ts](write-route-body.ts)
- [record.ts](record.ts)
- [refused-files.ts](refused-files.ts)

## How it connects

[Request tests](../../identity/README.md) use the examples to exercise session and route
checks.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/identity/write-routes.test.ts
```
