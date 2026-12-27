# Shared tests

[OpenCrane](../README.md) › Tests

**Checking changes to OpenCrane**

Change shared code → **Test it against common examples** → Fix any disagreement found

Several packages may need to test against the same example service or document. This folder
keeps those shared examples in one place, along with checks that compare several libraries
and tests of parts working together. A failure can mean that a package no longer handles a
common example correctly, that the event registry and the domain rules disagree, or that
connected parts no longer behave as expected.

## What it is responsible for

Keep shared test services and examples outside the applications shipped to customers.
Keep registry checks that compare several libraries together. Keep integration tests in
groups for the event store, permissions and handlers. Tests for a single package live with
the code they exercise.

## Main files

- [Shared fixtures](fixtures/README.md) lists the available examples and how to test them.
- [Event tests](events/README.md) checks how the registry uses domain rules.
- [Integration tests](integration/README.md) explains each group and what it covers.

## How it connects

Developers run these tests alongside the package tests. The root
[Vitest configuration](../vitest.config.ts) checks all suites. The
[Docker build context](../.dockerignore) excludes this folder.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run tests/fixtures
nice -n 10 npx vitest run --maxWorkers=1 tests/events
nice -n 10 npx vitest run --maxWorkers=1 tests/integration/event-store
nice -n 10 npx vitest run --maxWorkers=1 tests/integration/authz
nice -n 10 npx vitest run --maxWorkers=1 tests/integration/handlers
nice -n 10 npx vitest run --maxWorkers=1 tests/integration/models
```
