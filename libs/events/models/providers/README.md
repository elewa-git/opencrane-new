# Model provider records

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Model events](../README.md) › Model provider records

**Managing silo model providers**

Change or test a connection → **Validate provider event records** → Admit turns or rebuild choices

## What this is

Replacing a provider key means earlier passes prove nothing about the new secret. This
package checks connection settings, verification attempts, model choices and retirements in
memory so each test stays tied to its revision. It contacts no provider, secret store or
log, leaving call admission to Models.

## Where it fits

These [Model events](../README.md) belong to the [Record domain](../../../../docs/architecture/areas.md#record).
[Models](../../../models/main/src/admission/providers/README.md) decides whether
a connection may handle a call. The [event registry](../../main/src/registry.ts)
uses these definitions to check the corresponding records. They run in memory
and make no connection to the provider, the secret store or the event log.

```mermaid
flowchart LR
  models["Models<br/>check a connection"] -.-> records["Provider records<br/>validate saved settings"]
  events["Events<br/>register and replay"] -.-> records
  turns["Conversations<br/>admit a turn"] -.-> records
  records -.-> ids["Event fields<br/>identifiers and cents"]
  records -.-> refs["Connection fields<br/>secret references"]
  records -.-> definitions["Definitions<br/>event names and streams"]
  records -.-> zod["Zod<br/>validate the data"]
```

### Business logic

```mermaid
flowchart TD
  decision{"When retiring a connection, is this assistant being paused?"} -->|Yes| yesPath["Record the pause and keep the same model"]
  decision -->|No| noPath["Record the replacement choice"]
```

- A verification request, its dispatch and its result share one attempt ID, and a paid check
  can also name a reservation and its final cost in euro cents.
- A turn record keeps the provider together with the saved position of the choice that
  selected it, while older records without that pair stay readable.
- A retirement record cannot contain conflicting choices for the same assistant.

## What it is responsible for

- Check the names, key references and [model IDs](src/ids.ts) saved for a provider connection.
- Check a model choice or pause for an assistant or the whole silo.
- Check the [provider and its saved position](src/turn-binding.ts) together.
- Keep a verification result tied to the requested check and connection revision.
- Reject conflicting choices for the same assistant when retiring a connection.

## Processes it handles

**Admit a turn.** [Conversations](../../../conversations/admission/main/src/admission.schema.ts)
and [Budget reservations](../../../budgets/reservations/src/reservation.ts)
check the provider and the position that selected it. Both can read older
records that omit the pair.

**Check a provider.** A request identifies the connection revision and test.
The dispatch and result keep the same attempt ID. A paid check can also name
a reservation and record its final cost in euro cents.

**Retire a connection.** For each affected assistant, the record describes
the previous choice and its replacement or pause. A pause keeps the same model.
The [provider projection](../../../projections/models/providers/src/providers.ts) uses
these fields when it rebuilds the saved choices.

## How to run or test it

From the repository root, run
`nice -n 10 npx vitest run libs/events/models/providers/test tests/events/registry/test/security-rules.test.ts`
and `nice -n 10 npm run check:events`. Check earlier records with
`nice -n 10 npx vitest run tests/events/budgets/test/provider-turn-validation.test.ts`.

For example, check the name of a provider key without looking it up.

```ts
import { providerKeySchema } from '@opencrane/events-models-providers';

const saved = {
  providerId: 'primary',
  revision: 2,
  changedBy: 'lee',
  secretRef: 'secret:primary-key',
};
const key = providerKeySchema.parse(saved);
```

## Where to read more

See the [record formats](README.robot.md), [source guide](src/README.md),
[examples](test/README.md) and [event catalogue](../../../../docs/architecture/events.md).
