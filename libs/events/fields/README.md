# Common event fields

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Common event fields

**Recording changes in OpenCrane**

Enter a price or message → **Check the common values** → Save or replay the change

## What this is

A price of 150 should mean €1.50 wherever it appears. This package gives budgets, provider
receipts and tool catalogues the same check for money, and gives other records shared checks
for names and text. Bad values can then be caught before they are saved or replayed.

## Where it fits

[Events](../README.md) is part of [Record](../../../docs/architecture/areas.md#record).
The [event definitions](../main/src/data.ts) use these checks in the process
that writes or reads a record. They run in memory and make no network or
database calls. Each event still decides which fields are required.

```mermaid
flowchart LR
  budget["Budget events<br/>spending limits"] -.-> fields["Fields<br/>shared value checks"]
  web["Web<br/>budget editor"] -.-> protocol["Protocol<br/>budget requests"]
  protocol -.-> scope["Budget scope<br/>payer names"]
  budget -.-> scope
  commands["Command activity<br/>saved digests"] -.-> fields
  chat["Conversations<br/>messages and reports"] -.-> fields
  fields -.-> zod["Zod<br/>input validation"]
```

### Business logic

- Money is held in whole euro cents, so negative and fractional prices are refused.
- Text that PostgreSQL cannot store is refused, while ordinary text and emoji pass
  unchanged. Conversations adds its own length limit.
- When an original value must stay private, the record holds a digest, which is a short
  value worked out from it.

<details>
<summary>Technical details</summary>

Check common event fields before saving or replaying a change.
A price of 150 means €1.50. The same check protects a provider receipt,
a budget reservation and a tool catalogue from fractional cents.
A separate text check rejects characters that PostgreSQL cannot store
when a worker rebuilds the chat history. The Computer and Server share
the [record ID check](src/ids.ts) so that both accept the same upload references.

</details>

## What it is responsible for

- Check whole euro cents and non-empty identifiers.
- Keep the [request reference](../envelope/README.md) readable when replaying a saved event.
- Name the organisation, paying group or assistant whose limit applies.
- Reject NUL characters in team and assistant names.
- Require a lower-case SHA-256 digest when the original value must stay private.
- Keep free text out of a field intended for a short reason code.
- Check that text can be stored in JSONB, the format PostgreSQL uses for JSON data.

## Processes it handles

A writer checks a price in cents. A negative or fractional price fails before
the writer can save it. A reader rebuilding the spending totals applies the
same rule during replay. Validation alone cannot change a balance.

Before saving a message or a Computer report, [Conversations](../../conversations/main/README.md)
uses the [text check](src/storage-safe-text.ts) and applies its own length limit.
This keeps a message with a NUL character out of the event log. Ordinary text,
including emoji, passes through unchanged.

## How to run or test it

Run from the repository root. The [money tests](../../../tests/events/registry/test/money.test.ts)
also check every amount field in the registry.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-fields
nice -n 10 npx vitest run libs/events/fields/test tests/events/registry/test/money.test.ts
nice -n 10 npx vitest run tests/events/registry/test/conversation-plaintext.test.ts
```

```ts
import { centsSchema } from '@opencrane/events-fields';

const priceCents = centsSchema.parse(150);
```

## Where to read more

- [Field limits](README.robot.md) explains the exact formats.
- [Provider events](../models/providers/src/providers.ts) check reserved and settled amounts.
- [Command activity](../conversations/activity/src/command-activity.ts) records a digest of a command.
