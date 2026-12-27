# Chat directory protocol

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Protocol](../../README.md) › Chat directory protocol

Conversation data prepared -> **Directory reply checked and shaped** -> Conversation list rendered in Web

## What this is

`@opencrane/protocol-chat-directory` defines the runtime Zod schemas, TypeScript types and slug helper for conversation list replies in OpenCrane.

People browsing their conversations need a reliable list that can include an onboarding Welcome row alongside ordinary chats, recover cleanly when pagination cursors go stale and show readable URL slugs from opening messages. Without one shared contract, `server`, `web` and `conversations` would drift on row shapes, cursor limits and welcome-row handling.

Callers in `server`, `web` and `conversations` import this package directly from `@opencrane/protocol-chat-directory` (mapped to `src/directory.ts`) and receive checked list payloads, typed `ChatConversation` and `WelcomeListRow` objects, cursor invalidation signals and deterministic session slugs.

## Where it fits

This package sits between conversation storage and the Web client. It depends on `zod`, `@opencrane/events-conversations` and `@opencrane/protocol-conversations`, with zero dependency cycles. Across the codebase, 53 files consume its exports across `server`, `web` and `conversations`.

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

- Validating Welcome list rows with strict key checking via `welcomeListRowSchema` and exporting the `WelcomeListRow` type.
- Validating paginated conversation directory replies that include Welcome rows via `chatListWithWelcomeSchema` and re-exporting the `ChatConversation` type.
- Providing `chatListSchema` to parse a directory reply and filter out Welcome rows for conversation-only consumers.
- Validating cursor-invalidation replies via `chatListChangedSchema`.
- Deriving safe display slugs from message text via `sessionSlug`.

Cursor creation, page ordering, storage queries and access decisions about which conversations a member may see live outside this package.

## Processes it handles

- **Paginated list delivery** checks each page of `ChatConversation` and `WelcomeListRow` items together with an optional nullable `nextCursor` of up to 2000 characters.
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

- [README.robot.md](README.robot.md) for exact schemas, field constraints, export usage and verification details.
- [src/README.md](src/README.md) for the source folder guide.
- [test/README.md](test/README.md) for the test suite guide.
