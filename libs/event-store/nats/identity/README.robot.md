# NATS identities and certificates

[NATS identities and certificates](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/event-store-nats-identity/budget-role` | [src/budget-role.ts](src/budget-role.ts) |
| `@opencrane/event-store-nats-identity/certificates` | [src/certificates.ts](src/certificates.ts) |

## Contract

- `certificates` generates a fresh certificate authority and short-lived credentials in the
  caller's private directory, and `requirePublicUser` validates key format without granting
  broker permissions.
- `budgetWriterRole` returns a single-silo configuration builder that never mutates a broker,
  requiring callers to supply distinct public user keys and a clean installation template.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/event-store/nats/identity
nice -n 10 npx vitest run libs/event-store/nats/identity/test
```
