# Browser sessions

[Browser sessions](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/auth-sessions/request` | [src/request-session.ts](src/request-session.ts) |
| `@opencrane/auth-sessions` | [src/session.ts](src/session.ts) |

## Contract

- `sessionFor` selects the valid cookie at the supplied time. The caller still checks access
  and Origin.
- `decodeSession` separates failures into `SessionInvalidError` for missing, altered or
  malformed cookies and `SessionExpiredError` for well-formed cookies past their expiry.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/auth/sessions
nice -n 10 npx vitest run libs/auth/sessions/test
```
