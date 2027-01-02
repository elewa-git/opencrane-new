# Backup and recovery tests

[Backup and recovery tests](README.md)

## Contract

- Volume exports independently authenticate ownership, generation, archive, attempt, count,
  hash, and file and home identities, and recover every byte.
- Checks operator executable permissions for event backup and restore scripts inside local
  Vitest runs against temporary NATS broker fixtures.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/event-store/recovery
nice -n 10 npx vitest run tests/integration/event-store/recovery/test
```
