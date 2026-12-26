# Recovering an interrupted Memory command

## What this is

Find a saved Memory command and track interrupted writes until their outcome is known.
A person can lose a reply just after the event store has saved a correction.
A second attempt with the same command id must find the saved change before
deciding whether it is safe to try again.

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
