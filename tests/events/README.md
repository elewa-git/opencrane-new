# Event registry tests

[OpenCrane](../../README.md) › [Tests](../README.md) › Event registry tests

**Checking saved events across libraries**

Define a domain's event checks → **Compare them through the shared registry** → Build the services without test code

## What this is

Several parts of OpenCrane save events that other services read later. A spending record,
for example, has to satisfy both the public event reader and the budget checks. These tests
help developers find places where the two disagree about the same record.

## Where it fits

Developers run these suites together from the repository root, and a failure shows which
example broke an expected rule.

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

### Business logic

- A test belongs here when an event must pass checks from more than one library. Tests for a
  single validator stay beside that validator.
- The registry already loads the domain checks, so importing it back into a domain would
  create a cycle. Keeping the tests separate avoids this and leaves what a service loads
  unchanged.
- Independent examples of saved fields are kept here, so an accidental change to a writer's
  record shows up as a failure.

## What it is responsible for

Compare the public event parser with the checks that a domain supplies to the
registry. Keep independent examples of the fields that writers save.

## Processes it handles

- [Budgets](budgets/README.md) compares provider choices, spending holds and final charges.
- [Child conversations](children/README.md) covers requests, retries, refusals and invitations.
- [Computers](computers/README.md) checks delegated turns, control refusals and website settings.
- [Contracts](contracts/README.md) checks how domain packages and stream names bind to the
  registry, and which events the parser accepts or refuses.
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
