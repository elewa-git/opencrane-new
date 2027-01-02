# Publishing private files

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Secrets](../../README.md) › [Private files](../README.md) › Publishing private files

**Connecting a model provider**

Check the file reference → **Publish the complete file** → Open the saved value

Someone reading a private key should never open a half-written file. This code finishes
writing the value privately, then makes it visible under a checked name.

## What it is responsible for

Check the reference before building a path. Keep the first complete copy and
remove temporary files even when a competing writer already finished.

## Main files

- [File operations](provider-secrets.types.ts) describe the contract for callers.
- [Reference checks](reference.ts) resolve a verified name inside the caller’s directory.
- [Storage](provider-secrets.ts) publishes, reads and removes private files.
- [Absence check](missing.ts) recognises the Node error code for a missing file.

## How it connects

Callers supply the private directory, and the connection journal uses the same operations to
store recovery records separately from provider keys.

The caller supplies a private directory. Node links files on that filesystem.
The [connection journal](../../main/src/custody/connection-stage-journal.ts)
stores its recovery records separately from provider keys.

### Business logic

- The reference is checked before it becomes part of a file path.
- When two writers compete, the first complete copy stays and temporary files are removed.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) on a local filesystem.
