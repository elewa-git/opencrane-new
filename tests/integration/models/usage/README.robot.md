# Model usage and settlement tests

[Model usage and settlement tests](README.md)

## Contract

- Usage without an allow decision creates no charge, and a settlement must agree with the
  reserved tariff and reported tokens
- Competing manual resolutions leave one evidence-backed result, including after restart and
  projection replay

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/usage
nice -n 10 npx vitest run tests/integration/models/usage/test
```
