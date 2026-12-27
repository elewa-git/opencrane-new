# Catalogue permission tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Catalogue approval](../README.md) › Catalogue permission tests

**Reviewing a service's tools**

Prepare a sample page request → **Change its fields, server or policy** → Check that old permission ends

Permission to read one page of a tool list should end if the service or its policy changes
before the next page. These tests make such changes and try requests that carry private data
or ask for a different operation. A failure could mean that an outdated permission still
works or that private details can pass between services.

## What it is responsible for

Pin the fields needed to check a single page. Reject attempts to send
private data or request a different operation.

## Main files

[Reference examples](reference.test.ts) supply independent requests and
decisions, including a registration that no longer matches the operation.
[Authority tests](decision.test.ts) change the registered server or policy
between pages and verify that the old permission ends.

## How it connects

The tests call the same public checks that the package exports, using a disposable NATS
server and a local agent reader. They need no external server or credential.

The tests call the [validators](../src/reference.ts) through their public
package export. The authority tests use a disposable NATS server and a
local [agent](../../../agents/catalogue/README.md) reader. No external server
or credential is needed.

<details>
<summary>Technical details</summary>

Exercise both sides of the permission check without a live tool server.

</details>

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
