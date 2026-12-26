# Checks for all registered events

## What this is

Check every registered event for unexpected fields, unsafe text and invalid amounts.
Every writer supplies an example of its saved data. These tests make sure the
example and its declared fields follow the same rules as other events.

## Where it fits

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
