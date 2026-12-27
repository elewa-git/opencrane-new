# Chat participants source

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Chat Message Contracts](../../README.md) › [Chat participants protocol](../README.md) › Chat participants source

This folder holds the strict Zod schemas exported by `@opencrane/protocol-chat-participants`.

## Main files

- [participants.ts](participants.ts) defines `chatColleaguesSchema`, `chatGroupsSchema`, `chatGroupSnapshotSchema`, `chatParticipantCommandSchema` and `chatParticipantsSchema`.

## Callers

At runtime, `web` and `conversations` import directly from `@opencrane/protocol-chat-participants`, which resolves to [participants.ts](participants.ts).

## Boundaries

- Depends only on `zod` and `@opencrane/events-conversations/ids`.
- Checks strict object shapes, action variants, identifier formats and integer bounds for participant payloads and commands.
- Authorisation enforcement, concurrency checks against stored access positions and policy checks for history release happen elsewhere.

## Verification

```bash
nice -n 10 npm run typecheck -w libs/protocol/chat/participants
```

## Related guides

- [../README.md](../README.md)
- [../README.robot.md](../README.robot.md)
