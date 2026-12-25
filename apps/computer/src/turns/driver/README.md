# Turn driver

Describe the operations the bridge supplies to an assistant turn.

## What it is responsible for

Keep the permission to use a tool, a private session and the credential that authorises
a turn separate. The driver gives the runner only the operations it may call.

## Main files

[turn-driver.types.ts](turn-driver.types.ts) describes the required and optional operations.

## How it connects

The [bridge](../../bridge/README.md) provides these operations to the
[runner](../turn-runner.ts). A [thread loader](../threads/README.md) uses a smaller set.

## How to run or test it

Check every driver implementation from the repository root.

```sh
nice -n 10 npm run typecheck -w apps/computer
```
