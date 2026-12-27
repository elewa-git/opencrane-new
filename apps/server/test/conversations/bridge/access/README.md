# Saved session access

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Conversation tests](../../README.md) › [Computer bridge lifetime](../README.md) › Saved session access

**Recovering an interrupted turn**

Find the saved session → **Check limits and access** → Resume the work

After an interruption, a Computer may need the session and files saved earlier. These tests
check time limits, upload restrictions and access before any work resumes. A failure could
mean that work continues past its deadline, or that a Computer uses a saved session or file
it should be refused.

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

Bridge fixtures control the Computer's side of the connection, letting maintainers present
each saved input and check whether Server accepts it.

[Bridge fixtures](../../../support/bridge/README.md) let tests control the Computer side of
the connection.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/bridge/access
```
