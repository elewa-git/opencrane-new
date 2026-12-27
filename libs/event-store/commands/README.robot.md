# Event writing

[Event writing](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/event-store-commands/append-checked-state` | [src/append-checked-state.ts](src/append-checked-state.ts) |
| `@opencrane/event-store-commands/server-event` | [src/server-event.ts](src/server-event.ts) |

## Contract

- `appendCheckedState` keeps the original deadline and does not retry a conflict at the same
  global position.
- `serverEvent` fills in the writer and missing metadata. The caller must authorise the command
  first, and the payload is checked at append.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/event-store/commands
nice -n 10 npx vitest run libs/event-store/commands/test
```
