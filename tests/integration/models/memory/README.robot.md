# Memory access and policy tests

[Memory access and policy tests](README.md)

## Contract

- Signed context must match the request digest, signing key, algorithm and bounded claims.
- Both Memory catalogues expire five minutes after inspection starts.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/memory
nice -n 10 npx vitest run tests/integration/models/memory/test
```
