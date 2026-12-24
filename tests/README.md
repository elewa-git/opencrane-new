# Shared tests

Start here when several packages need to use the same example service or document.

## What it is responsible for

Keep shared test services and examples outside the applications shipped to customers.
Tests for a single package live with the code they exercise.

## Main files

See [shared fixtures](fixtures/README.md) for the available examples and how to test them.

## How it connects

The root [Vitest configuration](../vitest.config.ts) runs fixture tests alongside
package tests. The [Docker build context](../.dockerignore) excludes this folder.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run tests/fixtures
```
