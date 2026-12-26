# Credential storage tests

Check how the file store handles repeated and concurrent writes.

## What it is responsible for

Verify that a reader sees a complete file and a retry preserves the first published key.

## Main files

[provider-secrets.test.ts](provider-secrets.test.ts) exercises both cases.

## How it connects

The tests use temporary directories and synthetic values through the [provider key store](../src/custody/provider-secrets.ts).

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it).
