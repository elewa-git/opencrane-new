# Personal plan client

[Personal plan client](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-chatgpt-client/path` | [src/personal-plan-path.ts](src/personal-plan-path.ts) |
| `@opencrane/models-chatgpt-client` | [src/plan-client.ts](src/plan-client.ts) |
| `@opencrane/models-chatgpt-client/verification.types` | [src/verification-options.types.ts](src/verification-options.types.ts) |

## Contract

- `PersonalPlanFailure` separates lost permission from temporary failures without exposing
  provider details.
- `personalPlanPath` keeps the Server client and Agent Gateway on the same private account
  route.
- The client stays offline when the installation has no signing key or command port.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/chatgpt/client
```
