# Chat Feed Tests

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Chat Message Contracts](../../README.md) › [Chat Feed and Live Update Contracts](../README.md) › Chat Feed Tests

These tests check that valid chat data passes and malformed data is rejected before a caller uses it.

## Main files

| File | Area covered |
| --- | --- |
| [chat-mode.test.ts](chat-mode.test.ts) | Members and assistant on a newly created chat |
| [chat-update.test.ts](chat-update.test.ts) | Live conversation updates |
| [child-publication.test.ts](child-publication.test.ts) | Rows published from child chats |
| [command-activity.test.ts](command-activity.test.ts) | Command activity shown in a row |

## Boundaries

The tests exercise the data contracts. Access, storage and socket delivery belong to the packages that provide them.

## Verification

Vitest runs these files.

```sh
nice -n 10 npx vitest run libs/protocol/chat/feed
```

The checks under test are in [feed.ts](../src/feed.ts).
