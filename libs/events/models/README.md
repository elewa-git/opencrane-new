# Model events

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Model events

**Managing model providers and call costs**

Receive provider settings or usage → **Check the event fields** → Models checks prices and charges

OpenCrane needs reliable records to connect to model providers and explain what each call
cost. This group of packages checks saved provider settings, verification attempts,
retirements, token counts and the identifier of the price table. Models decides which prices
apply and whether a saved charge agrees with them.

## What it is responsible for

Check saved provider settings and the usage a provider reports. Models decides which prices apply and
whether the saved charge agrees with those prices.

## Main files

[Providers](providers/README.md) checks model choices, key references,
verification attempts, the provider selected for a turn and retirement records.
[Usage](usage/README.md) checks the numbers of tokens read and written and
the identifier of the price table.

## How it connects

The [reported call](../effects/src/effects.ts) and the
[final charge](../budgets/main/src/settlements.ts) use the same fields. The
[budget reader](../../models/main/src/budgets/README.md) checks those
fields again when it rebuilds spending from the event log.

<details>
<summary>Technical details</summary>

[Events](../README.md) checks the records that [Models](../../models/README.md)
uses to connect to providers and explain the cost of a call.

</details>

## How to run or test it

Run the [provider checks](providers/README.md#how-to-run-or-test-it)
and [usage checks](usage/README.md#how-to-run-or-test-it) from the repository root.
