# Extra JSON fields

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Protocol](../README.md) › Extra JSON fields

**Reading messages from a newer version**

Newer Server adds a detail → **Check and keep the extra field** → Older browser shows what it understands

## What this is

An older browser may receive a chat message with a detail it has never seen. The person
should still be able to read the message, and the extra detail should not be lost. This
check accepts values that JSON, the message format, can represent and keeps them unchanged.

## Where it fits

The checks for socket messages and chat rows use this validator for extra details. The event
registry can then see every key it needs for its own check.

[Protocol](../README.md) uses this check for
[socket messages](../connection/socket/src/messages.ts) and [chat rows](../chat/feed/src/feed.ts).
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

### Business logic

- Accepted values keep their original form and all their own fields.
- Values that a JSON message cannot contain are rejected.
- An object that appears in two places keeps both references, while an object that contains
  itself is rejected.
- The caller applies any limits on a particular field.
- Callers choose the object check for named fields and the wider check when a single value
  or list is allowed.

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
