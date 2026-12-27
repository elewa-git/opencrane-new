# Connection messages

Use a greeting to check that a WebSocket carries a message in both directions.
That socket can also carry event checks, member updates, messages from
conversations and a member’s own assistant and budget details.

## What it is responsible for

Keep client requests separate from server replies. Each domain checks
the fields it provides. Server checks whether a member may receive them.

## Main files

- [Connection checks](checks/README.md) cover greetings, errors and event checks.
- [Socket messages](socket/README.md) bring these checks together with
  subscriptions and live replies and define the member’s context messages.

## How it connects

[Server](../../../apps/server/src/realtime/websocket.ts) owns the socket. It checks the
session and chooses a handler. These [message checks](../README.md) run inside
the caller and do not open connections or write events.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/connection`
from the repository root.
