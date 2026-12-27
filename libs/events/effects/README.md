# External call outcomes

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › External call outcomes

**Paying for an assistant's external calls**

Reserve money for a call → **Check the reported outcome** → Settle or release the reservation

## What this is

When an assistant calls an outside service, money is reserved before the final cost is
known. The call may finish normally, or contact may be lost before the cost arrives. This
package checks the record of what happened and the evidence a person supplies to settle an
uncertain charge.

## Where it fits

The [event registry](../main/src/registry.ts) assigns these checks to the
effect stream. The [budget writer](../../models/main/src/budgets/actor.ts)
uses the same checks when it reads earlier calls. These checks run in memory.
They cannot make a call, release money or write to the event log.

```mermaid
flowchart LR
  registry["libs/events/main<br/>record catalogue"] -.-> effects["libs/events/effects<br/>call outcomes"]
  models["Models<br/>usage and replay"] -.-> effects
  audit["libs/projections/main<br/>audit view"] -.-> effects
  effects -.-> choices
  effects -.-> fields["libs/events/fields<br/>money and identifiers"]
  review["Protocol spending<br/>public charge details"] -.-> choices["libs/events/effects/values<br/>outcomes and evidence"]
  effects -.-> usage["libs/events/models/usage<br/>token counts"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Did the gateway report token counts?"} -->|Yes| yesPath["Budget calculates the charge"]
  decision -->|No| noPath["Charge may stay undecided"]
```

- The gateway reports token counts, an error or missing usage, and Budget calculates the
  charge from the model and price in the saved reservation.
- Releasing reserved money must record a cost of zero cents, and the settlement code
  separately checks the person's authority.

<details>
<summary>Technical details</summary>

Check what happened to an external call and how an uncertain charge was resolved.
An effect is a call made on an assistant's behalf. The gateway may
see a completed call or lose contact before learning what it cost. This
[Events](../README.md) package checks the records for both cases and the
evidence a person supplies to settle an uncertain charge.

</details>

## What it is responsible for

- Check [Gateway reports](src/gateway-usage.ts) and pass them to the writer.
  Budget calculates the charge.
- Check the permit, computer, destination and cost of a completed call.
- Share the recorded outcomes with the [public review checks](../../protocol/models/effects/README.md).
- Identify why a charge is still uncertain.
- Check the evidence for a final charge or the release of reserved money.

## Processes it handles

Gateway supplies token counts or reports an error or missing usage. The writer
gets the model and price from the saved reservation. Only the resulting event
can include the final cost.

A timeout can leave a reservation open. A person can use a provider receipt
to confirm the amount or a dispatch record to show the request never went
out. A release must cost zero cents. The [settlement code](../../models/main/src/budgets/settlement/reconciliation.ts)
checks the person's authority and the reservation.

## How to run or test it

Run these checks at the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-effects
nice -n 10 npx vitest run libs/events/effects/test
nice -n 10 npx vitest run --maxWorkers=1 tests/events/contracts/test/registry.test.ts
```

For example, a missing usage report leaves the price undecided.

```ts
import { effectUncertainDataSchema } from '@opencrane/events-effects';

const report = { permitId: 'permit_1', computerId: 'computer_1', reason: 'missing_usage' };
const checked = effectUncertainDataSchema.parse(report);
```

## Where to read more

- [Field rules](README.robot.md) list the saved evidence and outcomes.
- [Source guide](src/README.md) explains where the validators and receipt type live.
- [Budget events](../budgets/README.md) describe the resulting changes to a reservation.
