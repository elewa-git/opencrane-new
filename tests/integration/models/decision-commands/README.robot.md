# Private model command tests

[Private model command tests](README.md)

## Contract

- The budget signature is checked before any command fields are interpreted.
- Shutdown waits for private commands still running after their replies, then closes the socket
  once.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/decision-commands
nice -n 10 npx vitest run tests/integration/models/decision-commands/test
```
