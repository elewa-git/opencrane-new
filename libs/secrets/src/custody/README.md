# Credential storage

Keep provider keys and tool credentials private across retries and restarts.

## What it is responsible for

Store provider keys, check the identity of a saved credential and confirm its removal.

## Main files

- [connection-custody.ts](connection-custody.ts) works with Kubernetes Secrets.
- [connection-stage-journal.ts](connection-stage-journal.ts) records recovery details.
- [connection-stage-lock.ts](connection-stage-lock.ts) coordinates work on one profile.
- [provider-secrets.ts](provider-secrets.ts) publishes complete files in a private directory.
- [credential-patterns.ts](credential-patterns.ts) checks replies for copied private text.

## How it connects

The [public entry point](../index.ts) exposes these operations to callers.
The [licence notice](connection-custody.NOTICE) accompanies the Kubernetes checks.

## How to run or test it

Use the [package checks](../../README.md#how-to-run-or-test-it).
