# Checks for all registered events

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Event registry tests](../README.md) › Checks for all registered events

**Adding an event to the registry**

Register an event with an example → **Check it against the common rules** → Read the event safely later

## What this is

Every kind of event in OpenCrane comes with an example of the data it saves. These tests
hold all those examples to the same basic rules for privacy, text and money. A new event
joins the checks as soon as its domain registers it.

## Where it fits

Developers adding or changing an event use a failure to find the field that breaks a common
rule, including optional fields missing from the example.

These [shared tests](../README.md) run in Vitest. They read the
[event registry](../../../libs/events/main/src/registry.ts) and call each
registered validator. They also check the fields a schema accepts, including
optional fields absent from the example.

```mermaid
flowchart LR
  tests["Registry tests"] -.-> registry["Event registry"]
  tests -.-> fields["Amount checks"]
  registry -.-> domains["Domain definitions"]
  domains -.-> fields
```

### Business logic

- Every example must pass its own validator, and unexpected fields are refused.
- Amounts must be whole, non-negative euro cents.
- Raw credentials and private data are rejected where only a reference or digest belongs.
- Conversation text must fit the record and be safe to store.
- The checks run in memory without a broker or database.

## What it is responsible for

- Require every example to pass its own validator and reject unexpected fields.
- Check that all amounts are whole, non-negative euro cents.
- Reject raw credentials and private data where only references or digests belong.
- Check that conversation text fits the record and can be stored safely.

## Processes it handles

When a domain registers an event, its example joins the checks automatically.
The tests also try malformed fields in otherwise valid examples and check
which field failed. They run in memory without a broker or database.

## How to run or test it

Run the checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/test-events-registry
nice -n 10 npx vitest run --maxWorkers=1 tests/events/registry/test
```

## Where to read more

- [Test cases](test/README.md) lists the examples in each file.
- [Test contracts](README.robot.md) explains what each check covers.
- [Event catalogue](../../../docs/architecture/events.md) identifies the writer of each event.
