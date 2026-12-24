# Shared tests

Start here when several packages need to run against the same example service.

## What it is responsible for

Keep shared test services outside the applications shipped to customers.
Tests for a single package live with the code they exercise.

## Main files

See [shared fixtures](fixtures/README.md) for the available services and how to run them.

## How it connects

The root [Vitest configuration](../vitest.config.ts) runs fixture tests alongside
package tests. The [Docker build context](../.dockerignore) excludes this folder.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run tests/fixtures
```
