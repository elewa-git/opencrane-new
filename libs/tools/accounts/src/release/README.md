# Tool sign-in settings

A changed sign-in configuration needs to take effect on the next account check.

## What it is responsible for

Read the current operator settings and return the entry for one tool server.

## Main files

- [oauth-configuration-file.ts](oauth-configuration-file.ts) checks the entry before returning it.

## How it connects

[Server](../../../../../apps/server/src/main.ts) and its
[models process](../../../../../apps/server/src/models-main.ts) supply the file path.
An unreadable file leaves the settings unavailable.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/personal-connection-setup.test.ts`
from the repository root.
