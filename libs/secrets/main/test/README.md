# Credential storage tests

Check private connection settings and replies before using a credential.

## What it is responsible for

Refuse broken settings without exposing their contents. Leave an unconfigured
store disabled. Check that a previous key can stay available during rotation.

## Main files

- [Private replies](connection-custody-response.test.ts) cover the size limit,
  malformed responses and removal of fields the caller did not ask for.
- [Connection settings](connection-custody-file.test.ts) cover a missing mount,
  damaged private data and a previous key retained during rotation.

## How it connects

The tests use temporary directories for the
[settings reader](../src/custody/connection-custody-file.ts) and synthetic
HTTP responses for the [reply reader](../src/custody/connection-custody-response.ts).
They do not need a Kubernetes installation.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it).
