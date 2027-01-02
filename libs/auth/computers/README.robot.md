# Computer access and control

[Computer access and control](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/auth-computers/summary` | [src/computer-summary.ts](src/computer-summary.ts) |
| `@opencrane/auth-computers/credentials` | [src/credentials.ts](src/credentials.ts) |
| `@opencrane/auth-computers/control-phase` | [src/models/control-phase.model.ts](src/models/control-phase.model.ts) |
| `@opencrane/auth-computers/models/computer-control` | [src/models/computer-control.model.ts](src/models/computer-control.model.ts) |
| `@opencrane/auth-computers/models/computer-summary` | [src/models/computer-summary.model.ts](src/models/computer-summary.model.ts) |

## Contract

- `computerSummary` is a projection that can be rebuilt from the event log.
  `readComputerControl` describes how much of a takeover the saved records confirm and does not
  perform the takeover.
- `computerCredentials` signs the same route on first issue and renewal, and uses the first
  saved start when a Computer requests a fresh pass. It returns a personal route hint only for
  a saved plan choice without a company binding.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/auth/computers
nice -n 10 npx vitest run libs/auth/computers/test
```
