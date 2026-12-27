# Credential storage tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Secrets](../../README.md) › [Main](../README.md) › Credential storage tests

**Connecting a personal account**

Load sample private settings → **Refuse damaged settings** → Limit replies to requested fields

Damaged settings or an unexpected reply could expose private data. These tests check that
broken settings are refused without revealing their contents, and that replies are limited
to the requested fields. A failure could also mean that an unconfigured store is no longer
disabled, or that a previous key is lost during rotation.

## What it is responsible for

Refuse broken settings without exposing their contents. Leave an unconfigured
store disabled. Check that a previous key can stay available during rotation.

## Main files

- [Private replies](connection-custody-response.test.ts) cover the size limit,
  malformed responses and removal of fields the caller did not ask for.
- [Connection settings](connection-custody-file.test.ts) cover a missing mount,
  damaged private data and a previous key retained during rotation.

## How it connects

Developers run them against the settings and reply readers with temporary directories and
synthetic responses, without a Kubernetes installation.

The tests use temporary directories for the
[settings reader](../src/custody/connection-custody-file.ts) and synthetic
HTTP responses for the [reply reader](../src/custody/connection-custody-response.ts).
They do not need a Kubernetes installation.

<details>
<summary>Technical details</summary>

Check private connection settings and replies before using a credential.

</details>

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it).
