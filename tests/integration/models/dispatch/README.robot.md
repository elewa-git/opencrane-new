# Model dispatch checks

[Model dispatch checks](README.md)

## Contract

- If the gate reply is lost, the hold survives replay and a duplicate receives no send
  permission.
- A retried root append must still fall within valid access and the original deadline.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/dispatch
nice -n 10 npx vitest run tests/integration/models/dispatch/test
```
