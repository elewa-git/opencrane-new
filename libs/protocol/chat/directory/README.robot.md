# Chat directory protocol reference

## Package

- Root import `@opencrane/protocol-chat-directory` exposes [src/directory.ts](src/directory.ts) for runtime schemas and `sessionSlug`.
- Type-only import `@opencrane/protocol-chat-directory/types` exposes [src/directory.types.ts](src/directory.types.ts) for `WelcomeListRow` and `ChatConversation`.
- Dependencies `zod`, `@opencrane/events-conversations` (`@opencrane/events-conversations/ids`), `@opencrane/protocol-conversations` (`@opencrane/protocol-conversations/rows`) and `@opencrane/protocol-conversations-list` (`@opencrane/protocol-conversations-list/query`).
- Dependency cycles none.
- Runtime consumers are `server`, `web` and `conversations`.

## Exports

| Symbol | Export | Kind | Contract |
| --- | --- | --- | --- |
| `welcomeListRowSchema` | `@opencrane/protocol-chat-directory` | Zod strict object | `kind` literal `'welcome'`, `welcomeId` `chatIdSchema`, `route` literal `'/welcome'`, `title` literal `'Welcome'`, `createdAt` ISO datetime string, `activityAt` ISO datetime string, `unread` literal `0`, `archived` boolean, `archivePosition` non-negative integer |
| `WelcomeListRow` | `@opencrane/protocol-chat-directory/types` | TypeScript type | Welcome list row type matching `welcomeListRowSchema` |
| `chatListWithWelcomeSchema` | `@opencrane/protocol-chat-directory` | Zod object | `rows` array of `chatConversationSchema` or `welcomeListRowSchema`, `nextCursor` reuses the cursor from `conversationListQuery` (`@opencrane/protocol-conversations-list/query`) and may be `null` or missing |
| `ChatConversation` | `@opencrane/protocol-chat-directory/types` | TypeScript type | Conversation row type from `@opencrane/protocol-conversations/rows` |
| `chatListChangedSchema` | `@opencrane/protocol-chat-directory` | Zod object | `status` literal `'list_changed'` |
| `chatListSchema` | `@opencrane/protocol-chat-directory` | Zod transform | Parses via `chatListWithWelcomeSchema` and filters `rows` to entries where `row.kind !== 'welcome'`, returning `{ ...reply, rows }` |
| `sessionSlug` | `@opencrane/protocol-chat-directory` | Function `(text: string) => string` | Lowercases `text`, matches `/[\p{L}\p{N}]+/gu`, takes first 4 tokens, joins with `'-'`, slices to 24 chars, strips trailing `'-'`, returns `'personal-session'` when empty |

## Boundaries and limitations

- `welcomeListRowSchema` uses `z.strictObject` and rejects unknown keys.
- `chatListWithWelcomeSchema`, `chatListSchema` and `chatListChangedSchema` use non-strict `z.object`, which strips unrecognised top-level keys on parse.
- `chatListSchema` validates Welcome rows against `welcomeListRowSchema` before filtering them out, so a malformed Welcome row fails parsing.
- `sessionSlug` computes display slugs from text alone and holds no persistence or uniqueness guarantees.
- Access checks, conversation visibility filtering, cursor encoding and list mutation handling happen in other packages.

## Verification

```bash
nice -n 10 npm run typecheck -w libs/protocol/chat/directory
nice -n 10 npx vitest run libs/protocol/chat/directory
```
