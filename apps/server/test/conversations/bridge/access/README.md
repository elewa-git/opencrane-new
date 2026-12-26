# Saved session access

Check which saved inputs can be used after an interruption.

## What it is responsible for

Check time limits, restricted uploads and access to saved sessions before the bridge resumes
work.

## Main files

- [bridge-deadline.test.ts](bridge-deadline.test.ts)
- [bridge-file-access.test.ts](bridge-file-access.test.ts)
- [saved-session-guards.test.ts](saved-session-guards.test.ts)
- [saved-upload-guards.test.ts](saved-upload-guards.test.ts)
- [orphan-close.test.ts](orphan-close.test.ts)

## How it connects

[Bridge fixtures](../../../support/bridge/README.md) let tests control the Computer side of
the connection.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/access
```
