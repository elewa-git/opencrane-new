# Tool requests

Trace a tool from discovery to an authorised call.

## What it is responsible for

Check what a member may request, what an administrator can make available and when the
gateway may use the saved choice.

## Main files

- [Integration grants](integrations/README.md) cover access changes and recovery.
- [Tool access](access/README.md)
- [Tool approvals](approvals/README.md)
- [Tool catalogue](catalogue/README.md)
- [Tool installation](installation/README.md)

## How it connects

[Integration routes](../../src/integrations/README.md) handle the requests. The tests supply
sessions, grants and local tool responses.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools
```
