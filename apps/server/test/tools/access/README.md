# Tool access

Follow the permissions behind a member’s tool list.

## What it is responsible for

Check what a member may request, which settings an administrator may change and when a
removed grant takes effect.

## Main files

- [addon-requests.test.ts](addon-requests.test.ts)
- [my-tools.test.ts](my-tools.test.ts)
- [permission-routes.test.ts](permission-routes.test.ts)
- [egress-domains.test.ts](egress-domains.test.ts)
- [removal-gateway.test.ts](removal-gateway.test.ts)

## How it connects

[Integration routes](../../../src/integrations/README.md) handle the requests. The tests
supply sessions, grants and local tool responses.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/access
```
