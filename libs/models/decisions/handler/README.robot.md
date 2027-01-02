# Model and tool permission checks

[Model and tool permission checks](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-decisions-handler` | [src/decision.ts](src/decision.ts) |

## Contract

- The same credential, turn and spending checks run with or without an HTTP listener. The app
  owns the listener.
- Private context is prepared before the final access checks, which share one deadline. Logs
  identify the last check reached and omit credentials and request bodies.

- `internalRoutes` shares only the public keys used to verify capabilities. It leaves other agent
  requests to the turn checks and never runs a service command on this port.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/decisions/handler
```
