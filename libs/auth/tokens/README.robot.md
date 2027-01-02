# Signed passes for Computers and services

[Signed passes for Computers and services](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/auth-tokens/command-capability` | [src/command-capability.ts](src/command-capability.ts) |
| `@opencrane/auth-tokens` | [src/tokens.ts](src/tokens.ts) |

## Contract

- `verifyCommand` must receive the original command before schema defaults or field filtering
  change its digest. Each route supplies its own audience.
- `tokenIssuer` signs passes and `tokenVerifier` checks them. Computer passes are directed to
  Agent Gateway for the current Computer generation, and scan passes are bound to one
  `ScannerPurpose`.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/auth/tokens
nice -n 10 npx vitest run libs/auth/tokens/test
```
