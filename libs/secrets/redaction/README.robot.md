# Credential Text Detection

[Credential Text Detection](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/secrets-redaction` | [src/credential-patterns.ts](src/credential-patterns.ts) |

## Contract

- `credentialPatterns` generates matching variants and `containsCredentialText` inspects raw
  values, embedded fragments and layered URL encodings.
- This package has no runtime dependencies and performs detection only, leaving any redaction
  or refusal action to callers.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/secrets/redaction
```
