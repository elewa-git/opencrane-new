# Model call retry tests

[Model call retry tests](README.md)

## Contract

- Recovery cases compare the original reservation and decision stream, including after a
  restart
- Ordinary chat replay has no such recovery and is charged again, so automatic retries must
  stay off there

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/retries
nice -n 10 npx vitest run tests/integration/models/retries/test
```
