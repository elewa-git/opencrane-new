# Login flow state

[Login flow state](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/auth-flow` | [src/flow.ts](src/flow.ts) |

## Contract

- `decodeFlow` throws `FlowInvalidError` when the cookie was tampered with, has an unexpected
  shape or is older than `FLOW_MAX_AGE_SECONDS`.
- The decoded values are inputs to later checks. The caller compares the returned values and
  sends the PKCE verifier when exchanging the code for tokens.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/auth/flow
nice -n 10 npx vitest run libs/auth/flow/test
```
