# Managed model call startup tests

[Managed model call startup tests](README.md)

## Contract

- Provider history has its own ten-second limit, separate from the shorter access check
- Fixture checks keep gateway index reads and projection positions apart from the memory
  backend database handle

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/startup
nice -n 10 npx vitest run tests/integration/models/startup/test
```
