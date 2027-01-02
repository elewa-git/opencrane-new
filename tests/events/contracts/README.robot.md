# Event contract tests

[Event contract tests](README.md)

## Contract

- The parsing suite uses the assembled registry through `parseEventByType` to check membership,
  messages, approvals, spending, MCP, organisation and Computer reports.
- The registry suite checks bindings to nine domain packages, unique event types, and a stream
  and description for every entry. A stream name cannot supply a missing server ID or correct a
  malformed payload.
- The separate `tests/events/registry` package sweeps all registered examples.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/events/contracts
nice -n 10 npx vitest run tests/events/contracts/test
```
