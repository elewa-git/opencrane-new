# Conversation activity

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Conversation events](../README.md) › Conversation activity

**Following an assistant's work in chat**

Run a command → **Check the activity report** → Show its label in chat

## What this is

A member watching a chat should be able to see that a command finished without its private
details being exposed. They should also learn when part of a reply is missing. These checks
decide which details a Computer's activity report may leave in the conversation.

## Where it fits

This part of [Conversation events](../README.md) runs in memory.
[Server](../../../../apps/server/src/chat/reports/reports.ts) checks the active turn.
The [registry](../../main/src/registry.ts) checks the saved fields.
The [chat reader](../../../conversations/main/src/turns/messages/display.ts)
and [Protocol](../../../protocol/chat/feed/src/feed.ts) use the same command labels
when presenting the activity in a browser.

```mermaid
flowchart LR
  registry["Event registry"] -.-> activity["Conversation activity"]
  readers["Chat readers"] -.-> activity
  reports["Incoming reports"] -.-> activity
  activity -.-> names["Report names and labels"]
  activity -.-> turns["Turn identifiers"]
  activity -.-> fields["Event fields and definitions"]
  activity -.-> calls["Tool call IDs"]
```

### Business logic

- Tool call records leave out arguments, responses and error text.
- A finished command is saved with its digest and exit code, and may include a masked
  preview.
- When a request is refused, the record leaves out the arguments of that request.

## What it is responsible for

- Keep [tool call records](src/tool-activity.ts) free of arguments, responses and error text.
- Check a [command record](src/command-activity.ts) and its optional masked preview.
- Check a [native refusal](src/native-request.ts) without saving the request arguments.
- Pair [private reply events](src/private-reports.ts) with their checks and examples.
- Leave admission and permission to Server and persistence to the event store.

## Processes it handles

When a command finishes, the Computer sends its digest and exit code.
A reader can use the label without seeing the command text. When a private process
exits, the saved report names the conversation and turn. A separate report tells
the reader when a restart lost part of the reply.

## How to run or test it

Run the checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-conversations-activity
nice -n 10 npx vitest run --maxWorkers=1 libs/events/conversations/activity/test
nice -n 10 npx vitest run --maxWorkers=1 libs/conversations/reports/test/report-events.test.ts
nice -n 10 npx vitest run --maxWorkers=1 tests/events/registry/test/security-rules.test.ts
```

Check the label before adding it to a row in chat.

```ts
import { commandActivityLabelSchema } from '@opencrane/events-conversations-activity/command-activity';

const label = commandActivityLabelSchema.parse('Read a PDF');
```

## Where to read more

- [Record contracts](README.robot.md) lists the fields and limits.
- [Source guide](src/README.md) links the definitions to their callers.
- [Computer reports](../reports/README.md) lists the names accepted from the Computer.
