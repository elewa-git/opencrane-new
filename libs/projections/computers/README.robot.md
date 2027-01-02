# Computer status

[Computer status](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-computers/chat-state` | [src/computer-chat-state.ts](src/computer-chat-state.ts) |
| `@opencrane/projections-computers` | [src/computers.ts](src/computers.ts) |

## Contract

- `computers` defines the live projection, while `replayComputers` and `replayComputersTable`
  support a separate rebuild.
- `mapComputerRows` maps rows of type `ComputerDbRow`. Status rows can be rebuilt from the
  authoritative event log.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/computers
nice -n 10 npx vitest run libs/projections/computers/test
```
