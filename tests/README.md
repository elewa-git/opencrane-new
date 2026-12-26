# Shared tests

Start here when several packages need to use the same example service or document.

## What it is responsible for

Keep shared test services and examples outside the applications shipped to customers.
Keep registry checks that compare several libraries together. Tests for a single
package live with the code they exercise.

## Main files

- [Shared fixtures](fixtures/README.md) lists the available examples and how to test them.
- [Event tests](events/README.md) checks how the registry uses domain rules.

## How it connects

The root [Vitest configuration](../vitest.config.ts) runs event and fixture tests alongside
package tests. The [Docker build context](../.dockerignore) excludes this folder.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run tests/fixtures
nice -n 10 npx vitest run --maxWorkers=1 tests/events
```
