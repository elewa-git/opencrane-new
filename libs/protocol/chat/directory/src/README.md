# Chat directory source

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Chat Message Contracts](../../README.md) › [Chat directory protocol](../README.md) › Chat directory source

This folder holds the runtime schemas, TypeScript types and slug helper exported by `@opencrane/protocol-chat-directory`.

## Main files

- [directory.ts](directory.ts) defines `welcomeListRowSchema`, `chatListWithWelcomeSchema`, `chatListChangedSchema`, `chatListSchema` and `sessionSlug`, along with the internal `isConversationRow` type guard.
- [directory.types.ts](directory.types.ts) exports the type-only `WelcomeListRow` and `ChatConversation` definitions.

## Callers

At runtime, `server`, `web` and `conversations` import schemas and `sessionSlug` directly from `@opencrane/protocol-chat-directory`, which resolves to [directory.ts](directory.ts). Type-only consumers import `WelcomeListRow` and `ChatConversation` from `@opencrane/protocol-chat-directory/types`, which resolves to [directory.types.ts](directory.types.ts).

## Boundaries

- Depends only on `zod`, `@opencrane/events-conversations/ids`, `@opencrane/protocol-conversations/rows` and `@opencrane/protocol-conversations-list/query`.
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
