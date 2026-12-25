# Connection fields

## What this is

Check which saved secret a connection refers to.
A worker rebuilding an account can read the name of a key without receiving
the key itself. For example, `secret:calendar-1` names a stored credential.

## Where it fits

These [connection events](../README.md) belong to the [Record domain](../../../../docs/architecture/areas.md#record).
[Account records](../../main/src/connections.ts) and
[provider records](../../models/providers/src/providers.ts) use the same check.
It runs in memory without a network or database call.

```mermaid
flowchart LR
  accounts["Accounts<br/>connect a tool"] -.-> records["Events<br/>check saved changes"]
  providers["Providers<br/>save a key reference"] -.-> records
  records -.-> refs["Connection fields<br/>secret names"]
  refs -.-> zod["Zod<br/>check the spelling"]
```

## What it is responsible for

- Check the prefix and allowed characters of a saved secret reference.
- Leave key storage, retrieval and permission checks to the caller.

## Processes it handles

**Connect an account.** An account event names the secret it needs.
A missing name or a name containing a space fails the check.

**Replay a provider change.** A worker reads which key a provider used.
The check reads the reference without fetching the key.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/main/test/security-rules.test.ts` at the root.
For example, read a saved calendar account reference.

```ts
import { secretRefSchema } from '@opencrane/events-connections/secret-reference';

const saved = secretRefSchema.parse('secret:calendar-1');
```

## Where to read more

See the [field contract](README.robot.md), [source guide](src/README.md)
and [event catalogue](../../../../docs/architecture/events.md).
