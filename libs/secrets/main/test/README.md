# Credential storage tests

Check whether private connection settings allow the service to open its credential store.

## What it is responsible for

Refuse broken settings without exposing their contents. Leave an unconfigured
store disabled. Check that a previous key can stay available during rotation.

## Main files

- [Connection settings](connection-custody-file.test.ts) cover a missing mount,
  damaged private data and a previous key retained during rotation.

## How it connects

The tests use temporary directories and synthetic values for the
[settings reader](../src/custody/connection-custody-file.ts).
They do not need a Kubernetes installation.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it).
