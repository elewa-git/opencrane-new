# Effective access

Saved membership can change before a command completes.

## What it is responsible for

Refuse writes when a membership changed and preserve the original access deadline.

## Main files

- [member-authority.ts](member-authority.ts) checks roles, permissions and saved changes.

## How it connects

The [People library](../../README.md) exposes these operations to callers.

## How to run or test it

Run the focused tests from the repository root.

```sh
nice -n 10 npx vitest run apps/server/test/ownership-access.test.ts
```
