# Private turn callers

[Private turn callers](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/computers-private-callers` | [src/private-callers.ts](src/private-callers.ts) |

## Contract

- `privateCallers` compares only the digest of the supplied authorisation header and checks
  expiry on use, even if the timer has yet to run.
- The registry limits the number and lifetime of callers and keeps one thread for each active
  turn.
- Access ends before the bridge is notified of closure, and all active turns are released
  before the registry shuts down.
- The package does not start a process or grant lasting access.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/computers/private-callers
```
