# Chat directory protocol reference

## Package

- Root import `@opencrane/protocol-chat-directory` exposes [src/directory.ts](src/directory.ts).
- Dependencies `zod`, `@opencrane/events-conversations` (`@opencrane/events-conversations/ids`) and `@opencrane/protocol-conversations` (`@opencrane/protocol-conversations/rows`).
- Dependency cycles none.
- Consumers 53 files across runtime importers `server`, `web` and `conversations`.

## Exports

| Symbol | Kind | Usage (all / production) | Contract |
| --- | --- | --- | --- |
| `welcomeListRowSchema` | Zod strict object | 1 / 1 | `kind` literal `'welcome'`, `welcomeId` `chatIdSchema`, `route` literal `'/welcome'`, `title` literal `'Welcome'`, `createdAt` ISO datetime string, `activityAt` ISO datetime string, `unread` literal `0`, `archived` boolean, `archivePosition` non-negative integer |
| `WelcomeListRow` | TypeScript type | 4 / 2 | `z.infer<typeof welcomeListRowSchema>` |
| `chatListWithWelcomeSchema` | Zod object | 5 / 2 | `rows` array of `chatConversationSchema` or `welcomeListRowSchema`, `nextCursor` optional nullable string with max length 2000 |
| `ChatConversation` | TypeScript type | 36 / 28 | `z.infer<typeof chatConversationSchema>` |
| `chatListChangedSchema` | Zod object | 4 / 3 | `status` literal `'list_changed'` |
| `chatListSchema` | Zod transform | 13 / 3 | Parses via `chatListWithWelcomeSchema` and filters `rows` to entries where `row.kind !== 'welcome'`, returning `{ ...reply, rows }` |
| `sessionSlug` | Function `(text: string) => string` | 2 / 2 | Lowercases `text`, matches `/[\p{L}\p{N}]+/gu`, takes first 4 tokens, joins with `'-'`, slices to 24 chars, strips trailing `'-'`, returns `'personal-session'` when empty |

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
