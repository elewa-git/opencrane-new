# Spending requests

Check budget summaries, unresolved calls and decisions before displaying a result.

## What it is responsible for

Keep a refusal to change a selected budget separate from loss of access to the whole page.
Each reply belongs to the request that started it.

## Main files

The [spending requests](spending-reads.ts) validate HTTP replies for both the budget and
unresolved call sections.

## How it connects

The [limit editor](../limits/README.md) and [call review](../effects/README.md) keep their
own drafts. Protocol checks the shapes returned by Server.

## How to run or test it

Run the [request tests](spending-reads.spec.ts) with the [Spending
suite](../README.md#how-to-run-or-test-it).
