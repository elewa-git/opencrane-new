# Lossless JSON for tools

## What this is

Read tool requests without changing the spelling of their numbers.
The reader can tell `1`, `1.0` and `1e0` apart even when a JavaScript number would
give all three the same value.

## Where it fits

[Private requests](../../models/decision-request/README.md) use this check before
decoding a command. [Remote tools](../../tools/remote/README.md) compare the
arguments sent to a server with its reply. Both can read a message without loading
the [Events](../README.md) [registry](../main/README.md).

```mermaid
flowchart LR
  requests["Private requests"] -.-> reader["Lossless JSON"]
  remote["Remote tools"] -.-> reader
  reader -.-> digest["Saved digests"]
  reader -.-> zod["Zod string check"]
```

## What it is responsible for

- Check that a message contains one complete value with distinct field names.
- Sort object keys for comparison while keeping the original order available.
- Keep number text and array order when calculating a tool argument digest.

## Processes it handles

When a tool call needs approval, its argument digest identifies the reviewed input.
The reader runs in memory in Node. The caller checks the domain fields and decides
whether it may send the call. Parsing alone grants no permission.

## How to run or test it

Compare the same object received with two different key orders.

```ts
import { losslessJson } from '@opencrane/events-json';

const sent = losslessJson('{"b":1.0,"a":2}');
const reviewed = losslessJson('{"a":2,"b":1.0}');
const sameArguments = sent.digest === reviewed.digest;
```

Run the checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-json
nice -n 10 npx vitest run --maxWorkers=1 libs/events/json/test
```

## Where to read more

See the [wire format](README.robot.md), [source guide](src/README.md)
and [reader tests](test/README.md).
