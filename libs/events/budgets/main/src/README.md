# Checking saved budget changes

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Budget events](../../README.md) › [Main](../README.md) › Checking saved budget changes

**Validating saved budget stream records**

Read a budget record → **Check its limit, allowance or charge** → Return the checked fields

Replay can explain past spending only if the saved amounts and identifiers are valid. The
code here checks spending limits, reasons for a stop, turn allowances, retries, expired
reservations and final charges. It keeps no running balance because the budget writer owns
the balances and decides whether to spend.

## What it is responsible for

Check identifiers, spending amounts and evidence of a stop or settlement.
The budget writer owns the running balances and the decision to spend.

## Main files

- [Limits](limits.ts) owns `@opencrane/events-budgets/limits` for ceilings,
  periods, stop reasons and refused work. It also supplies the period and
  cause checks for the public explanation of a stop.
- [Roots](budget-root.ts) owns `@opencrane/events-budgets/roots` for turn
  allowances, retries and permanent stops.
- [Settlements](settlements.ts) owns `@opencrane/events-budgets/settlements`
  for reservation expiry and final charges.

## How it connects

The [budget scope](../../../fields/src/budget.types.ts) names the same payers in
saved ceilings, spending stops and requests from Web.
The [event registry](../../records/src/budget-events.ts) checks these records
against [shared fields](../../../fields/README.md) and
[model usage](../../../models/usage/README.md) during replay.

<details>
<summary>Technical details</summary>

Use the checks for the record being read. They run without a network connection.

</details>

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
