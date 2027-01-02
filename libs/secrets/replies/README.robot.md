# Private Reply Reader

[Private Reply Reader](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/secrets-replies` | [src/connection-custody-response.ts](src/connection-custody-response.ts) |

## Contract

- `readResponseText` and `readResponse` apply byte limits before JSON decoding or event
  reading, returning only fields accepted by the caller's schema.
- `decodeToken` rejects empty or oversized decoded base64 credentials, and `matchesMetadata`
  checks every required label and annotation on a stored object.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/secrets/replies
nice -n 10 npx vitest run libs/secrets/replies/test
```
