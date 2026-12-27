# Event store write tests

[Event store write tests](README.md)

## Contract

- Exercises the `EVENTS` stream configuration, `historyChecked` pre-write validation, and
  atomic account access position checks against a local JetStream broker fixture.
- Checks that saved recovery history stays out of serialised receipts and that failed duplicate
  readbacks remain uncertain.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/event-store/writes
nice -n 10 npx vitest run tests/integration/event-store/writes/test
```
