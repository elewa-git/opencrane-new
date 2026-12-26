# Reading a call outcome

A completed call and a charge that needs review use different records.

## What it is responsible for

Check evidence from a gateway or a person before replay uses the cost.

## Main files

[Gateway usage](gateway-usage.ts) accepts token counts or failure evidence before
the writer calculates a charge. It selects the callback that accepts each
checked report. [effects.ts](effects.ts) names and checks observed, uncertain and resolved calls.
[effect-values.ts](effect-values.ts) names each result, reason and kind of evidence.
[effects.types.ts](effects.types.ts) describes the checked gateway receipt.

## How it connects

Use [shared fields](../../fields/README.md) for money and references, and
[model usage](../../models/usage/README.md) for token counts. The
[registry](../../main/src/registry.ts) pairs each check with a saved example.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
