# Gateway delivery checks

[Gateway delivery checks](README.md)

## Contract

- Replay can rebuild delivery status without appending events or probing the gateway again.
- Port checks keep test listeners outside the outgoing connection range and preserve the cause
  of a bind conflict.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/delivery
nice -n 10 npx vitest run tests/integration/models/delivery/test
```
