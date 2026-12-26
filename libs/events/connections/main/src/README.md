# Connection records

Check the details saved when a member connects an account or selects one for a tool.

## What it is responsible for

Describe accepted records for personal and company accounts. The caller checks access.

## Main files

- [Profiles](profiles.ts) checks account changes, consent attempts and profile choices.
- [Secret references](secret-reference.ts) checks the prefix and characters of a saved key name.

## How it connects

The [event registry](../../../main/src/mcp-events.ts) uses these checks when saving and
replaying changes. [Providers](../../../models/providers/README.md) can check a key
name on its own. The [package guide](../README.md) gives an example.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/main/test/security-rules.test.ts` from the root.
