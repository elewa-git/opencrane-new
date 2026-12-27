# Spending request checks

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Budget checks](../../README.md) › [Spending reports](../README.md) › Spending request checks

**Checking spending reports**

Request a spending report → **Test the first access checks** → Load permitted charges

A signed-out visitor should learn nothing about whether spending data is available. These
tests send the same invalid limit to three report requests, with and without a signed
session. A failure could reveal that information or confuse a missing sign-in with a bad
filter or unavailable service.

## What it is responsible for

Keep missing sessions, missing services and invalid filters distinct.
A signed-out visitor cannot tell whether the report data is available.

## Main files

[Report requests](report-request.test.ts) send the same invalid limit to all
three endpoints with and without a signed session.

## How it connects

They run without a database or event log, while the other report tests check permission
changes during a real page load.

The [Server routes](../../../../src/models/README.md) run in Fastify without
a database or event log. [The other report tests](../README.md) check
permission changes while a real page is loading.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/budgets/spending/access` from the root.
