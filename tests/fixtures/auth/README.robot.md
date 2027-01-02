# Sign-in test provider

[Sign-in test provider](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/auth-fixture` | [test/fixtures.ts](test/fixtures.ts) |
| `@opencrane/auth-fixture/provider` | [src/mock-oidc-provider.ts](src/mock-oidc-provider.ts) |
| `@opencrane/auth-fixture/provider-types` | [src/mock-oidc-provider.types.ts](src/mock-oidc-provider.types.ts) |

## Contract

- `testAuthConfig` from `@opencrane/auth-fixture` supplies the sign-in settings a test needs.
- `sessionCookie` from `@opencrane/auth-fixture` supplies a session for exercising a signed-in flow.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/fixtures/auth
nice -n 10 npm test -- libs/auth/oidc/test/oidc-client.test.ts
```
