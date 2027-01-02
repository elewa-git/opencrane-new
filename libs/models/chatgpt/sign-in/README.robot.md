# ChatGPT sign-in and renewal

[ChatGPT sign-in and renewal](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-chatgpt-sign-in/provider` | [src/provider.ts](src/provider.ts) |
| `@opencrane/models-chatgpt-sign-in/types` | [src/provider.types.ts](src/provider.types.ts) |
| `@opencrane/models-chatgpt-sign-in/registration` | [src/registration.ts](src/registration.ts) |
| `@opencrane/models-chatgpt-sign-in/renewal` | [src/renewal.ts](src/renewal.ts) |

## Contract

- `loadClient` requires a hosted registration, the exact callback and a 256-bit key before
  sign-in.
- `verifyDiscovery` stops sign-in when the advertised endpoints differ from the trusted ones.
- `createRenewal` saves an outcome only if the grant is unchanged and the member still has
  access.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/chatgpt/sign-in
```
