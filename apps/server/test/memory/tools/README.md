# Private Memory tools

Exercise the private tools a member’s own assistant can use.

## What it is responsible for

Verify the catalogue, caller identity and receipts for private changes made through the
gateway.

## Main files

- [Preparing an offer](admission/README.md) checks access before and after discovery.
- [Offer examples](native-examples.ts) describe expected permissions and installation checks.
- [Offering a built-in tool to a private turn](native/README.md)
- [personal-correct-forget-native.test.ts](personal-correct-forget-native.test.ts)
- [private-memory-catalogue.test.ts](private-memory-catalogue.test.ts)
- [private-tools-approval.test.ts](private-tools-approval.test.ts)
- [remember-backend-delivery.test.ts](remember-backend-delivery.test.ts)

## How it connects

[Memory fixtures](../../support/memory/README.md) supply saved facts and the local gateway
callers used by these tests.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/tools
```
