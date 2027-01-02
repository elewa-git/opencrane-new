# Chat directory protocol

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Protocol](../../README.md) › [Chat Message Contracts](../README.md) › Chat directory protocol

Conversation data prepared → **Directory reply checked and shaped** → Conversation list shown in Web

## What this is

People open their conversation list to find a chat and pick up where they left off. `@opencrane/protocol-chat-directory` describes the list they receive, which contains their normal chats and optionally a Welcome row for onboarding.

Sharing one format helps every part of OpenCrane read the list in the same way. It also gives callers a clear signal when their place in a long list is out of date and creates readable URL slugs from opening messages.

Callers in `server`, `web` and `conversations` import the runtime checks and `sessionSlug` from `@opencrane/protocol-chat-directory` (mapped to `src/directory.ts`). They get back checked list replies, signals that a cursor is no longer valid and consistent session slugs. The `ChatConversation` and `WelcomeListRow` types come from `@opencrane/protocol-chat-directory/types` (mapped to `src/directory.types.ts`).

## Where it fits

This package sits between conversation storage and the Web client, giving `server`, `web` and `conversations` one shared format for the conversation list.

```mermaid
flowchart LR
  conversations["conversations"] -->|supplies conversation list data| server["server"]
  server -->|serves list pages and list_changed| web["web"]
  conversations -.-> dir["@opencrane/protocol-chat-directory"]
  server -.-> dir
  web -.-> dir
  dir -.-> zod["zod"]
  dir -.-> eventsConv["@opencrane/events-conversations"]
  dir -.-> protoConv["@opencrane/protocol-conversations"]
  dir -.-> protoConvList["@opencrane/protocol-conversations-list"]
```

### Business logic

Directory payloads follow three core rules.

- A directory page can mix regular conversation rows with a fixed-shape Welcome row whose route is `/welcome`, whose title is `Welcome` and whose unread count is `0`.
- Callers that consume legacy conversation-only lists parse through `chatListSchema`, which validates the full payload and strips Welcome rows while keeping `nextCursor`.
- When a saved change invalidates an active page cursor, a `list_changed` reply tells the reader to restart paging once.
- A session slug is derived on demand from the first message text for display, without storing a separate title in business state.

```mermaid
flowchart TD
  payload["Incoming directory payload"] --> isChanged{"status equals list_changed"}
  isChanged -->|Yes| restart["Match chatListChangedSchema and restart paging once"]
  isChanged -->|No| parsePage["Validate rows and optional nextCursor"]
  parsePage --> readerKind{"Caller expects welcome rows"}
  readerKind -->|Yes| keepAll["chatListWithWelcomeSchema keeps conversations and welcome rows"]
  readerKind -->|No| filterOut["chatListSchema removes rows with kind equal to welcome"]

  text["First message text"] --> slugify["Lowercase, take up to 4 word tokens, join with hyphens, cap at 24 chars"]
  slugify --> hasSlug{"Result is non-empty"}
  hasSlug -->|Yes| returnSlug["Return derived slug"]
  hasSlug -->|No| fallback["Return personal-session"]
```

## What it is responsible for

- Validating Welcome list rows with strict key checking via `welcomeListRowSchema` and exporting the `WelcomeListRow` type from `@opencrane/protocol-chat-directory/types`.
- Validating paginated conversation directory replies that include Welcome rows via `chatListWithWelcomeSchema` and exporting the `ChatConversation` type from `@opencrane/protocol-chat-directory/types`.
- Providing `chatListSchema` to parse a directory reply and filter out Welcome rows for conversation-only consumers.
- Validating cursor-invalidation replies via `chatListChangedSchema`.
- Deriving safe display slugs from message text via `sessionSlug`.

Cursor creation, page ordering, storage queries and access decisions about which conversations a member may see live outside this package.

## Processes it handles

- **Paginated list delivery** checks each page of `ChatConversation` and `WelcomeListRow` items together with a `nextCursor` that reuses the cursor from `conversationListQuery` and can be `null` or missing.
- **Legacy list filtering** transforms a validated mixed directory reply into conversation-only rows through `chatListSchema`.
- **Cursor invalidation signalling** recognises `{ status: 'list_changed' }` so readers know to restart pagination once.
- **Session slug formatting** lowercases input text, takes up to four Unicode letter-or-number tokens, joins them with hyphens, caps the output at 24 characters, trims trailing hyphens and falls back to `personal-session`.

## How to run or test it

Run typechecking for this package with the following command.

```bash
nice -n 10 npm run typecheck -w libs/protocol/chat/directory
```

Run the Vitest suite for this package with the following command.

```bash
nice -n 10 npx vitest run libs/protocol/chat/directory
```

## Where to read more

- [README.robot.md](README.robot.md) for exact schemas, field constraints, export paths and verification details.
- [src/README.md](src/README.md) for the source folder guide.
- [test/README.md](test/README.md) for the test suite guide.
