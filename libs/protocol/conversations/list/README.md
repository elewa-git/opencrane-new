# Conversation lists

## What this is

Identify a member’s recent or archived conversation list from a link or request.
Both links and searches must open the list the member chose. Each archive or
read command names the membership it is meant to change.

## Where it fits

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
