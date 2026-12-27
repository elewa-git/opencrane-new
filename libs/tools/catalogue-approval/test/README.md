# Catalogue permission tests

Exercise both sides of the permission check without a live tool server.

## What it is responsible for

Pin the fields needed to check a single page. Reject attempts to send
private data or request a different operation.

## Main files

[Reference examples](reference.test.ts) supply independent requests and
decisions, including a registration that no longer matches the operation.

## How it connects

The tests call the [validators](../src/reference.ts) through their public
package export. These examples need no remote server or credentials.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
