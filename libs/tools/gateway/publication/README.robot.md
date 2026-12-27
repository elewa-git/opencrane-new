# Prepare and confirm gateway tool settings

[Prepare and confirm gateway tool settings](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-gateway-publication/admission` | [src/gateway-admission.ts](src/gateway-admission.ts) |
| `@opencrane/tools-gateway-publication/generation` | [src/gateway-generation.ts](src/gateway-generation.ts) |

## Contract

- `prepareGatewayConfiguration` reads events for one silo and stops loading saved changes when
  the caller cancels. `PublicationUnavailable` reports a missing or changed publication without
  exposing the saved settings.
- `gatewayAdmission` matches request headers to a published route and its delivery receipt. A
  successful match does not run the tool.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/gateway/publication
nice -n 10 npx vitest run libs/tools/gateway/publication/test
```
