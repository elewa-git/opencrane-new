# Browser connections

This folder keeps the website's live connection to the server running. It lets chat pages receive new messages as they arrive and tells them when access has ended.

## What it is responsible for

- Checks incoming messages against the shared message rules before passing them to pages.
- Sends private replies and their clearance straight to current listeners, outside the recent-message cache.
- Reconnects after a dropped connection, with varied waits so browsers do not all retry together.
- Blocks new private replies while the browser checks a returning tab's session.
- Stops reconnecting after an access-related closure and tells open chats to clear their content.
- Reads the public organisation name supplied by the installation.
- Supplies replaceable browser navigation and connection helpers for checks.
- Gives People and conversation reads a shared way to wait and cancel while the
  server applies saved changes.

## Main files

| File | What it does |
| --- | --- |
| `websocket.service.ts` | Manages the live connection, recent messages and connection status. |
| `socket-factory.ts` | Supplies browser connections, page addresses and random retry timing. |
| `organisation-name.ts` | Reads and trims the public organisation name. |
| `navigate.ts` | Supplies normal browser navigation and chat links that change pages without reloading. |
| `read-retry.ts` | Spaces read attempts and stops them when the page leaves or time runs out. |

## How it connects

[Chat](../chat/README.md) uses the live connection; [sign-in](../features/identity/sign-in/README.md)
uses navigation. The connection reaches [the server](../../../../server/README.md)
at `/ws` and uses [shared message rules](../../../../../libs/protocol/README.md).
The [browser session](../../../state/identity/README.md) tells the connection
when to end private delivery. There is no saved queue of outgoing messages here.

Browse [all website pages and shared controls](../README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/core/*.spec.ts'
```
