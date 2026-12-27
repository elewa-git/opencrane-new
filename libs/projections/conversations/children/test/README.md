# Side conversation index tests

A stale retry or activation must leave the original request available for recovery.

## What it is responsible for

Check that each saved change affects only the intended request.

## Main files

[Child request tests](child-requests.test.ts) replay failures and retries,
reopen the database and check the stored identifiers and event positions.

## How it connects

The [database fixture](../../../main/test/database.ts) creates and drops a
PostgreSQL database. The [Server recovery cases](../../../../../apps/server/test/conversations/children/recovery/README.md)
also check the decisions made after reading these rows.

## How to run or test it

Follow the [database test instructions](../README.md#how-to-run-or-test-it).
