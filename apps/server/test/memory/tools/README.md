# Private Memory tools

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Memory request fixtures](../README.md) › Private Memory tools

**Using Memory through a personal assistant**

Check the member’s access → **Offer the approved private tools** → Record the change with a receipt

Where Memory is set up and enabled, a member's personal assistant can offer private tools
for working with saved facts. These tests check the list of tools, the caller's identity and
the receipts for private changes. A failure could mean that a tool is offered to the wrong
caller, or that a change cannot be confirmed.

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

Shared Memory fixtures provide the saved facts and the local gateway callers that request
and use these tools.

[Memory fixtures](../../support/memory/README.md) supply saved facts and the local gateway
callers used by these tests.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/tools
```
