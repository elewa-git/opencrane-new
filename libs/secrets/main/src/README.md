# Private credential operations

Find where a caller stores a provider key or a member's connection credential.

## What it is responsible for

Expose storage and recovery through `@opencrane/secrets`. The caller checks
who has access and saves the event that names the active copy.

## Main files

- [index.ts](index.ts) lists the public functions and types.
- [Credential storage](custody/README.md) covers private files, Kubernetes and recovery.

## How it connects

The [server](../../../../apps/server/src/main.ts) supplies private settings.
[Tools](../../../tools/accounts/src/personal/personal-key-save.ts) checks the requester before saving
a personal key. [Ops](../../../../apps/ops/src/worker.ts) starts the cleanup handler.

## How to run or test it

Run `nice -n 10 npx vitest run libs/secrets/main/test` from the repository root.
The tests use temporary files and synthetic keys.
