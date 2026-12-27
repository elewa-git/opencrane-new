# Connection messages

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Protocol](../README.md) › Connection messages

**Keeping a browser up to date**

Open a connection → **Exchange checked messages** → Show live updates

A browser needs an open connection to receive changes as they happen. A simple greeting
confirms that messages travel in both directions. The same connection can then carry member
updates, conversation messages and a member's own assistant and budget details.

## What it is responsible for

Keep client requests separate from server replies. Each domain checks
the fields it provides. Server checks whether a member may receive them.

## Main files

- [Connection checks](checks/README.md) cover greetings, errors and event checks.
- [Socket messages](socket/README.md) bring these checks together with
  subscriptions and live replies and define the member’s context messages.

## How it connects

Server checks the session and chooses who handles each message, using these checks to read
what was sent.

[Server](../../../apps/server/src/realtime/websocket.ts) owns the socket. It checks the
session and chooses a handler. These [message checks](../README.md) run inside
the caller and do not open connections or write events.

### Business logic

- Client requests and server replies are kept separate.
- Each part of the product checks the fields it provides.
- Server decides whether a member may receive those details.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/connection`
from the repository root.
