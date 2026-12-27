# Outbound connection checks

[Outbound connection checks](README.md)

## Contract

- The guard reads the complete TLS ClientHello without terminating TLS.
- Rebuilding a receipt in PostgreSQL neither appends events nor opens relays.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/egress
nice -n 10 npx vitest run tests/integration/models/egress/test
```
