# Computer and running turn records

[Computer and running turn records](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/events-computers-bridge` | [src/bridge-events.ts](src/bridge-events.ts) |

## Contract

- `computerEvents` and `bridgeEvents` are separate exports, and both are assembled from
  definitions owned by the Computer and conversation event packages.
- These exports describe records only. They do not start a Computer, grant desktop access or
  run a turn.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/events/computers/bridge
```
