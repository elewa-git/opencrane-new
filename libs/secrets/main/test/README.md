# Credential storage tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Secrets](../../README.md) › [Main](../README.md) › Credential storage tests

**Connecting a personal account**

Load sample private settings → **Refuse damaged settings** → Keep the previous key available

Damaged settings could expose private data. These tests check that broken settings are
refused without revealing their contents. A failure could also mean that an unconfigured
store is no longer disabled, or that a previous key is lost during rotation.

## What it is responsible for

Refuse broken settings without exposing their contents. Leave an unconfigured
store disabled. Check that a previous key can stay available during rotation.

## Main files

- [Test guide for replies](../../replies/README.md) covers the separate reply checks.
- [Connection settings](connection-custody-file.test.ts) cover a missing mount,
  damaged private data and a previous key retained during rotation.

## How it connects

Developers run these tests against the [settings reader](../src/custody/connection-custody-file.ts)
with temporary directories. They do not need a Kubernetes installation.

The separate [reply tests](../../replies/test/connection-custody-response.test.ts) use synthetic
HTTP responses to cover the size limit, malformed responses and removal of fields the caller
did not ask for.

<details>
<summary>Technical details</summary>

Check private connection settings before opening the credential store.

</details>

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it).
