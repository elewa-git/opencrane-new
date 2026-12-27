# Personal ChatGPT Grant Store

[Personal ChatGPT Grant Store](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/secrets-chatgpt` | [src/credentials.ts](src/credentials.ts) |
| `@opencrane/secrets-chatgpt/schema` | [src/schema.ts](src/schema.ts) |

## Contract

- `credentialStore` encrypts grants for their owner under random private filenames, swaps
  staged files by rename and removes staged or active files after disconnect.
- `CredentialClient` restricts storage to a private directory and registered audience, and
  `credential` validates the `Credential` shape.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/secrets/chatgpt
```
