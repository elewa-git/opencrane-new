# Checking key status

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Facts recorded for an assistant](../README.md) › Checking key status

**Checking how a key affects a fact**

Check a fact without its key → **Add the key and recheck** → Delete the key and recheck

A saved fact depends on a private key, and that key can be missing, present or deleted. This
test follows one revision through all three states to see how each affects the next request.
A failure could mean that a missing key goes unnoticed or that a fact stays visible after
its key is deleted.

## What it is responsible for

Verify that a missing key interrupts the check and a deleted key hides the fact.

## Main files

[Key status](key-status.test.ts) checks a single revision before and after
provisioning and again after deletion.

## How it connects

The test creates a temporary key directory, so it needs no database or running service. A
missing key must interrupt the check, while a deleted key must hide the fact.

The test uses [Projections](../../../projections/main/README.md) to create
a temporary key directory. It needs no database or running service.

## How to run or test it

Run `nice -n 10 npx vitest run libs/memory/recorded-facts/test` from the repository root.
