# Event registry tests

## What this is

Use these shared tests when an event has to pass checks from more than one library.
Tests for one validator stay next to that validator.

## Where it fits

The [registry](../../libs/events/main/src/registry.ts) loads the domain checks.
Importing the registry back into a domain would create a cycle.
These tests can import both without changing what a service loads.

```mermaid
flowchart LR
  runner["Vitest"] --> suites["Registry tests"]
  suites -.-> registry["Event registry"]
  suites -.-> domains["Domain checks"]
  registry -.-> domains
```

## What it is responsible for

Compare the public event parser with the checks that a domain supplies to the
registry. Keep independent examples of the fields that writers save.

## Processes it handles

- [Budgets](budgets/README.md) compares provider choices, spending holds and final charges.
- [Child conversations](children/README.md) covers requests, retries, refusals and invitations.
- [Computers](computers/README.md) checks delegated turns, control refusals and website settings.
- [Memory](memory/README.md) checks changes to facts, saved context and review spending.
- [People](people/README.md) checks identifiers, personal choices and shared membership.
- [Registry rules](registry/README.md) checks all event examples, spending units and privacy.
- [Tools](tools/README.md) covers requests for a service, Computer settings,
  saved credentials and the outcome of a dispatch.

## How to run or test it

Run the suites together from the repository root. Each suite also lists its own type check.

```sh
nice -n 10 npx vitest run --maxWorkers=1 tests/events
```

## Where to read more

- The [root test configuration](../../vitest.config.ts) includes each package's test folder.
- The [image build](../../.dockerignore) excludes these packages.
- [Shared tests](../README.md) explains where to put a new example.
