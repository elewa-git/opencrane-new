# Permission ordering tests

[Permission ordering tests](README.md)

## Contract

- Role checks compare replay with both saved and delivered appointment order.
- Boolean receipt checks remain compatible while outage status is exposed to callers.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/authz/order
nice -n 10 npx vitest run tests/integration/authz/order/test
```
