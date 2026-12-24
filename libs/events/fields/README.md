# Common event fields

## What this is

Check common event fields before saving or replaying a change.
A price of 150 means €1.50. The same check protects a provider receipt,
a budget reservation and a tool catalogue from fractional cents.

## Where it fits

[Events](../README.md) is part of [Record](../../../docs/architecture/areas.md#record).
The [event definitions](../main/src/data.ts) use these checks in the process
that writes or reads a record. They run in memory and make no network or
database calls. Each event still decides which fields are required.

```mermaid
flowchart LR
  budget["Budget events<br/>spending limits"] -.-> fields["Fields<br/>shared value checks"]
  providers["Provider events<br/>price tables"] -.-> fields
  commands["Command activity<br/>saved digests"] -.-> fields
  fields -.-> zod["Zod<br/>input validation"]
```

## What it is responsible for

- Check whole euro cents and non-empty identifiers.
- Require a lower-case SHA-256 digest when the original value must stay private.
- Keep free text out of a field intended for a short reason code.

## Processes it handles

A writer checks a price in cents. A negative or fractional price fails before
the writer can save it. A reader rebuilding the spending totals applies the
same rule during replay. Validation alone cannot change a balance.

## How to run or test it

Run from the repository root. The [money tests](../main/test/money.test.ts)
also check every amount field in the registry.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-fields
nice -n 10 npx vitest run libs/events/main/test/money.test.ts
```

```ts
import { centsSchema } from '@opencrane/events-fields';

const priceCents = centsSchema.parse(150);
```

## Where to read more

- [Field limits](README.robot.md) explains the exact formats.
- [Provider events](../main/src/provider-events.ts) apply the amount check to prices.
- [Command activity](../main/src/command-activity.ts) records a digest of a command.
