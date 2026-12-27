# Personal ChatGPT plan links

[Personal ChatGPT plan links](README.md)

## Contract

- Cancellation must match the exact session, origin, tenant, member and state.
- Refused membership remains distinct from a malformed confirmation or transport failure in the
  client contract.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/chatgpt
nice -n 10 npx vitest run tests/integration/models/chatgpt/test
```
