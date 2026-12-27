# Chat Feed Source

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Chat Message Contracts](../../README.md) › [Chat Feed and Live Update Contracts](../README.md) › Chat Feed Source

This folder holds the checks for chat rows, history pages and live updates.

## Main file

[feed.ts](feed.ts) contains every schema in the package. The root import `@opencrane/protocol-chat-feed` exposes it directly.

[feed.types.ts](feed.types.ts) contains the `ComputerState` and `ChatRow` types. The type-only import `@opencrane/protocol-chat-feed/types` exposes it directly.

The schema file starts with computer state and subscribe requests. It then builds the row check, the live update messages and the history page.

## Boundaries

Event packages own the detailed rules for their events. This file selects the fields needed for display and applies the right check for each row type. Access, storage and delivery are handled by callers.

## Who calls it

The server, web app, conversations code and `protocol-connection-socket` import this package.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/protocol/chat/feed
nice -n 10 npx vitest run libs/protocol/chat/feed
```

See the [technical guide](../README.robot.md) for exact fields and limits.
