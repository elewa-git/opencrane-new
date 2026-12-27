# Chat directory source

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Chat directory protocol](../README.md) › Chat directory source

This folder holds the runtime schemas, TypeScript types and slug helper exported by `@opencrane/protocol-chat-directory`.

## Main files

- [directory.ts](directory.ts) defines `welcomeListRowSchema`, `WelcomeListRow`, `chatListWithWelcomeSchema`, `ChatConversation`, `chatListChangedSchema`, `chatListSchema` and `sessionSlug`, along with the internal `isConversationRow` type guard.

## Callers

Runtime importers in `server`, `web` and `conversations` import directly from `@opencrane/protocol-chat-directory`, which resolves to [directory.ts](directory.ts).

## Boundaries

- Depends only on `zod`, `@opencrane/events-conversations/ids` and `@opencrane/protocol-conversations/rows`.
- Verifies wire shapes for directory pages, Welcome rows and cursor invalidation replies, and derives display slugs from message text.
- Conversation lookup, cursor generation and membership visibility checks live elsewhere.

## Verification

```bash
nice -n 10 npm run typecheck -w libs/protocol/chat/directory
nice -n 10 npx vitest run libs/protocol/chat/directory
```

## Related guides

- [../README.md](../README.md)
- [../README.robot.md](../README.robot.md)
- [../test/README.md](../test/README.md)
