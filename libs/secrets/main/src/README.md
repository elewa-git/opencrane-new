# Private credential operations

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Secrets](../../README.md) › [Main](../README.md) › Private credential operations

**Connecting a personal account**

Check the member's access → **Save the private credential** → Record the active copy

Provider keys and members' connection credentials need a private home. This code stores them
and helps recover account changes that were left unfinished.

## What it is responsible for

Store provider credentials and recover pending account changes. The caller checks
who has access and saves the event that names the active copy.

## Main files

- [Private files](../../files/README.md) stores encrypted grants and recovery records.
- [Connection settings](custody/connection-custody-file.ts) opens the configured credential store.
- [Credential storage](custody/README.md) covers private files, Kubernetes and recovery.

## How it connects

Server supplies the private settings, Tools checks the requester before saving a personal
key, and Ops starts the cleanup handler.

The [server](../../../../apps/server/src/main.ts) supplies private settings.
[Tools](../../../tools/credentials/personal/src/personal-key-save.ts) checks the requester before saving
a personal key. [Ops](../../../../apps/ops/src/worker.ts) starts the cleanup handler.

### Business logic

- The caller decides who has access before asking for a credential to be saved.
- The caller also saves the event that names the active copy.

## How to run or test it

Run `nice -n 10 npx vitest run libs/secrets/main/test` from the repository root.
The tests use temporary files and synthetic keys.
