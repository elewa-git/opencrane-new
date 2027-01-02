# Recovering an interrupted Memory command

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Memory](../README.md) › Recovering an interrupted Memory command

**Recovering a lost reply**

Reply is lost after a change → **Find the original attempt** → Return the result or consider retrying

## What this is

A correction may be saved just before the connection drops, leaving the person unsure
whether it worked. This package looks for the original attempt before anyone tries again. It
also keeps a small private record of interrupted writes until their outcome is known.

## Where it fits

[Memory changes](../changes/README.md) runs these checks inside
[Server](../../../apps/server/src/memory/README.md). It supplies the event
store and a private directory. The command handler checks permission and
decides what to save.

```mermaid
flowchart LR
  server["apps/server<br/>requests and startup"] -.-> changes["libs/memory/changes<br/>save, correct and forget"]
  changes -.-> recovery["libs/memory/command-recovery<br/>find the original attempt"]
  recovery -.-> events["libs/events<br/>revision checks"]
  recovery -.-> digest["libs/events/digest<br/>command references"]
  recovery -.-> operations["Protocol<br/>correction and deletion names"]
  recovery -.-> history["libs/event-store<br/>saved events"]
  recovery -->|writes and clears| file["Private directory<br/>interrupted attempts"]
```

The event store records each change in NATS JetStream. A local file names
an attempt that still needs checking. The event for that command determines
whether it took effect.

### Business logic

```mermaid
flowchart TD
  decision{"Is the original change saved?"} -->|Yes| yesPath["Use the saved result"]
  decision -->|No| noPath["Handler decides on retry"]
```

- An attempt is identified by its silo, requester, scope, command id and whether a member or
  assistant made it, so an assistant cannot take a member's receipt.
- The saved event determines whether a change took effect, while the local record only marks
  an attempt that needs checking.
- Local records hold the revision and stage without the fact's text, and damaged files are
  rejected.
- After a restart, Server has the handler check its records and clear each one once its
  outcome is settled.

## What it is responsible for

- Identify the original request by silo, requester, scope, command id and
  whether the requester acted as a member or an assistant.
- Read only the missing events when the caller supplies earlier ones.
- Record the revision and stage of an interrupted attempt without saving
  the text of the fact. Reject damaged files.

## Processes it handles

**A member retries a correction.** The command checks for a saved receipt.
The reader continues from the last known event and keeps the caller’s
deadline. An assistant using the same id cannot take the member’s receipt.

**Server restarts during a write.** Server asks the command handler to
check its private records. The handler uses the original reference to
find the result. It clears the record once the outcome is settled.

## How to run or test it

Run the tests from the repository root. They supply event rows and use a
temporary directory. They require no running services.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-command-recovery
nice -n 10 npx vitest run libs/memory/command-recovery/test
```

Compare two callers that use the same command id.

```ts
import assert from 'node:assert/strict';
import { commandReference } from '@opencrane/memory-command-recovery/command-history';

const human = commandReference('example', 'notes', 'sam', 'save');
const assistant = commandReference('example', 'notes', 'sam', 'save', 'agent');
assert.notEqual(human, assistant);
```

## Where to read more

- [Implementation](src/README.md) explains the reader and local files.
- [Recovery contracts](README.robot.md) list the saved fields and stage names.
- [Tests](test/README.md) show the cases a restart must handle.
- [Memory](../README.md) explains who can access the result.
