# Conversation activity

## What this is

Check what a Computer reports about commands and private replies.
A conversation can show that a command finished without storing its arguments.
It can also record that part of a reply is missing.

## Where it fits

This part of [Conversation events](../README.md) runs in memory.
[Server](../../../../apps/server/src/chat/reports/reports.ts) checks the active turn.
The [registry](../../main/src/registry.ts) checks the saved fields.
The [chat reader](../../../conversations/main/src/turns/messages/display.ts)
and [Protocol](../../../protocol/main/src/chat.ts) use the same command labels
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
