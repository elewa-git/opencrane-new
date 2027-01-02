# Conversation lists

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Conversation messages](../README.md) › Conversation lists

**Finding a saved conversation**

Follow a saved link → **Select the right list** → Load the first page

## What this is

Members keep recent and archived conversations in separate lists. A saved link or search
must open the list they chose, even when they return later. These names and checks also make
sure that an archive or read command states which membership it should change.

## Where it fits

Web uses the names to select a section, and Server checks each request before Conversations
reads the list.

[Web](../../../../apps/web/state/conversations/list/README.md) reads these names when
someone opens a saved chat link, selects a section or requests a page. They are part
of the [conversation protocol](../README.md).
[Server](../../../../apps/server/src/chat/README.md) checks the request before
[Conversations](../../../conversations/main/src/turns/history/README.md)
reads the list. [Preferences](../../../conversations/preferences/README.md)
checks the member's access before saving a choice.

```mermaid
flowchart LR
  web["Web"] -->|opens a saved link| sections["List sections"]
  server["Server"] -->|checks a search| query["List query"]
  query -->|matches a choice| sections
  web -->|archive or read| commands["Preference commands"]
  commands -->|check join and event IDs| ids["Conversation IDs"]
  commands -->|checked request| choices["Conversation preferences"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Has the member archived this conversation?"} -->|Yes| yesPath["Match it to the archived list"]
  decision -->|No| noPath["Match it to the recent list"]
```

- Visible chats and the welcome conversation follow the same section filter.
- Search text, page size and the length of the next page token are checked.
- A change must carry a valid command ID, join ID and requested position.

## What it is responsible for

- Name the sections used in saved links and conversation requests.
- Apply the same section filter to a visible chat and the welcome conversation.
- Check search text, page size and the length of the token for the next page.
- Check the command ID, join ID and requested position for a change.

## Processes it handles

The member follows a link to archived conversations. Web selects that section and
asks Server for the first page. Server decides which conversations the member
can see. The names are ordinary values that need no network connection or storage.

## How to run or test it

```ts
import { ConversationSection } from '@opencrane/protocol-conversations-list/sections';

const link = '/workspace/conversations?section=' + ConversationSection.Archived;
```

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-conversations-list
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/conversations/list/test
```

## Where to read more

- [Saved links](README.robot.md) lists exact values and the browser fixture.
- [Code guide](src/README.md) links the public module.
- [Test guide](test/README.md) explains the independent examples.
