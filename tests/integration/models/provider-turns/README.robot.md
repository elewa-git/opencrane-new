# Provider choice within a turn

[Provider choice within a turn](README.md)

## Contract

- Older stored shapes remain readable, while new records require complete provider fields.
- Provider claims are refused on the static-key route before dispatch or reservation, even when
  they match a recorded choice.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/provider-turns
nice -n 10 npx vitest run tests/integration/models/provider-turns/test
```
