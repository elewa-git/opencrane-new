# Ownership and membership checks

[Ownership and membership checks](README.md)

## Contract

- Ownership migration has a ten-second limit across its waits and reads, and the final append
  must start before expiry
- A personal assistant receives Memory access only for an owner who has completed onboarding

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/ownership
nice -n 10 npx vitest run tests/integration/models/ownership/test
```
