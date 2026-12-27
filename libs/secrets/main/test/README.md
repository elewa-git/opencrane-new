# Credential storage tests

Check private connection settings and the file store used by provider keys.

## What it is responsible for

Refuse broken settings without exposing their contents. Leave an unconfigured
store disabled. Verify that a reader sees a complete file and a retry preserves the first published key.

## Main files

- [Connection settings](connection-custody-file.test.ts) cover a missing mount,
  damaged private data and a previous key retained during rotation.
- [Provider key writes](provider-secrets.test.ts) exercise retries and concurrent writes.

## How it connects

The tests use temporary directories and synthetic values for the
[settings reader](../src/custody/connection-custody-file.ts) and
[provider key store](../src/custody/provider-secrets.ts).
They do not need a Kubernetes installation.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it).
