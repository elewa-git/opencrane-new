# Extra JSON fields

## What this is

Check JSON fields without losing data a newer sender included.
An older browser may understand a chat message without knowing what
every detail means. It can still keep those details in their original form.

## Where it fits

[Protocol](../README.md) uses this check for
[socket messages](../connection/socket/src/messages.ts) and [chat rows](../main/src/chat.ts).
The event registry needs every key when it checks a message. The validator
runs in Web, Server and Computer without a connection to a database.
Use `messageObjectSchema` when reading named fields from a message.
Use `messageJsonSchema` when a scalar or array is also allowed.

```mermaid
flowchart LR
  messages["Socket messages"] -.-> fields["JSON fields"]
  rows["Chat and assistant lists"] -.-> fields
  fields -.-> checks["Zod"]
  messages -.-> registry["Events<br/>event type and fields"]
```

## What it is responsible for

- Keep the original value and all its own fields.
- Reject values a JSON message cannot contain, including circular references.
- Leave any restrictions on a particular field to the caller.

## Processes it handles

A newer Server adds details to a chat row. The browser checks the known
fields and uses this validator for the extra details. If the same object
appears in two places, keep both references. If it contains itself, reject it.

## How to run or test it

Run the tests at the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/json/test
nice -n 10 npm run typecheck -w @opencrane/protocol-json
```

Give the check one value from a decoded message.

```ts
import { messageJsonSchema } from '@opencrane/protocol-json';

const details = { revisions: [1, null, 'earlier'] };
const checked = messageJsonSchema.parse(details);
```

## Where to read more

Read the [value rules](README.robot.md), [source guide](src/README.md)
and [examples](test/README.md).
