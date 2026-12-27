# Tool access

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Tool requests](../README.md) › Tool access

**Managing a member's tools**

Request a tool → **Check the member's permissions** → Update the tool list

A member's tool list should reflect what they are currently allowed to use. These tests
check which tools a member may request, which settings an administrator may change and when
a removed permission takes effect. A failure could mean that a removed tool remains usable
or that a permitted request is refused.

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

The tests send signed-in requests to the integration routes with prepared grants and local
tool replies, then compare the access each person receives.

[Integration routes](../../../src/integrations/README.md) handle the requests. The tests
supply sessions, grants and local tool responses.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/access
```
