# Memory text

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Memory event checks](../README.md) › Memory text

**Saving and reading personal text**

Receive personal or persona text → **Check encoding and control codes** → Store or use accepted text

## What this is

Personal answers, remembered facts and approved personas move across storage, encryption and
chat turns, so corrupt or oversized strings must be caught early. This package verifies in
memory that text fits UTF-8 byte limits and survives encoding and decoding unchanged. Making
no service calls, it leaves access control and encryption to callers.

## Where it fits

The [Memory event checks](../README.md) apply before and after storage.
[Protocol](../../../protocol/memory/save/README.md) checks a request to remember a fact.
[Projections](../../../projections/memory/key-custody/src/memory-keys.ts) checks decrypted text.
[Computer](../../../../apps/computer/src/turns/input/README.md) checks an approved
persona before using it in a turn.

```mermaid
flowchart LR
  request["Save a fact"] -.-> check["Memory text"]
  reader["Read a saved fact"] -.-> check
  turn["Use a persona"] -.-> check
  check -.-> zod["Zod"]
```

### Business logic

- Text is encoded to UTF-8 and decoded back, failing if the round trip changes any character
  or exceeds byte limits.
- Tabs and newlines remain allowed for formatting, whereas other control codes below 32 are
  refused.
- Empty text is refused.

<details>
<summary>Technical details</summary>

Check the text of personal answers, approved personas and remembered facts.
The text must survive a round trip through UTF-8 without changing.

</details>

## What it is responsible for

- Check the UTF-8 byte length and reject invalid Unicode.
- Allow tabs and newlines while refusing other control codes below 32.
- Leave the text unchanged. The caller controls access and encryption.

## Processes it handles

When the server checks an answer it measures what would be stored in UTF-8,
then decodes those bytes and compares the result with the supplied text.
This runs in memory and makes no service calls.

## How to run or test it

From the repository root, run the validator checks and the isolated image example.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-memory-text
nice -n 10 npx vitest run --maxWorkers=1 libs/projections/memory/key-custody/test/memory-keys.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/computer/test/installation/record-id-runtime.test.ts
```

Use the same validator when reading a fact.

```ts
import { memoryTextSchema } from '@opencrane/events-memory-text';

const accepted = memoryTextSchema.safeParse('Use UK English');
const refused = memoryTextSchema.safeParse('');
```

## Where to read more

- [Text contract](README.robot.md) explains byte limits and control codes.
- [Source guide](src/README.md) identifies the validator and its callers.
- [Event catalogue](../../../../docs/architecture/events.md) lists saved changes.
