# Chat commands

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Chat commands

**Taking part in a chat**

Member submits a request → **Check the command fields** → Server checks access and saves

## What this is

A person may start a chat, post a message or stop a reply, and each request needs different
details. The command checks make sure those details belong together before Server saves
anything. For example, a file sent without text is fine, while an empty message with no
files is refused.

## Where it fits

[Server](../../../apps/server/src/chat/routes.ts) checks the submitted fields
and supplies the signed-in member's id. [Conversations](../main/README.md)
also checks commands from workers before looking up earlier messages.
These checks run in memory. The caller checks access and saves the event.
The writer tells Server when it has found an earlier matching command so
a retry can recover the saved result without starting another write.

```mermaid
flowchart LR
  server["Server · chat routes"] -.-> checks["Chat command checks"]
  writer["Conversations · writing a change"] -.-> checks
  checks -.-> events["Events · chat modes and file limits"]
  checks -.-> protocol["Protocol · request fields and plan offers"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the message have text or a file?"} -->|Yes| yesPath["Check the other details"]
  decision -->|No| noPath["Refuse the message"]
```

- Choosing a personal plan is kept separate from the message, and Server must still check
  that the member can use that plan.

## What it is responsible for

Check that the fields belong together and that a request matches its route.
A valid message may still be refused if the member has left the chat.

## Processes it handles

- Keep the chat id in the route when posting to an existing conversation.
  A second id in the body could point to a different chat.
- Check the fields for an assistant, a colleague or a group when starting a chat.
- Return a member's choice to use their personal plan separately from the message.
  Server still has to check that the member can use that plan.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/conversations-commands
nice -n 10 npx vitest run libs/conversations/commands/test/
```

To read a message sent to an existing chat, supply the chat id from the route.

```ts
import { chatCommandFields, readChatCommand } from '@opencrane/conversations-commands';

const body = { id: 'post_1', text: 'Can you review this?' };
const fields = chatCommandFields.parse(body);
const message = readChatCommand(fields, 'member_1', 'chat_1');
```

## Where to read more

See [Conversations](../README.md), [request checks](src/README.md), [field rules](README.robot.md)
[tests](test/README.md) and [how messages are saved](../main/src/turns/messages/README.md).
