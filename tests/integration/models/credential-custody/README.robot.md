# Credential custody checks

[Credential custody checks](README.md)

## Contract

- Replay returns custody references only, and a profile without an exact generation stays
  unavailable.
- OAuth callback cases change access or configuration during publication and private reads,
  then expect a refusal.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/credential-custody
nice -n 10 npx vitest run tests/integration/models/credential-custody/test
```
