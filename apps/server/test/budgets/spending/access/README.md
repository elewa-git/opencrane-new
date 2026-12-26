# Spending request checks

Check what a report reveals before its filters or charges are read.

## What it is responsible for

Keep missing sessions, missing services and invalid filters distinct.
A signed-out visitor cannot tell whether the report data is available.

## Main files

[Report requests](report-request.test.ts) send the same invalid limit to all
three endpoints with and without a signed session.

## How it connects

The [Server routes](../../../../src/models/README.md) run in Fastify without
a database or event log. [The other report tests](../README.md) check
permission changes while a real page is loading.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/budgets/spending/access` from the root.
