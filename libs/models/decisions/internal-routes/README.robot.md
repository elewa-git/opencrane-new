# Gateway keys and provider checks

[Gateway keys and provider checks](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-decisions-internal-routes` | [src/decision-internal.ts](src/decision-internal.ts) |

## Contract

- `internalRoutes` shares only the public keys used to verify capabilities.
- Other agent requests are left to the turn checks, and no service command is executed on this
  port.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/decisions/internal-routes
```
