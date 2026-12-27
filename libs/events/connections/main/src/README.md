# Connection records

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Connection events](../../README.md) › [Connection records](../README.md) › Source

**Connecting accounts to assistants**

Sign in to an account → **Check the saved record** → Select it for a tool

Connecting a calendar or choosing a company account leaves a record that other services rely
on later. These definitions describe what an accepted record looks like for personal and
company accounts. They cover sign-in, renewal, selection and withdrawal, while the caller
checks access.

## What it is responsible for

Describe accepted records for personal and company accounts. The caller checks access.

## Main files

- [Accounts](accounts.ts) checks how personal and company accounts start or renew access.
  The same subject check applies to a returned identity and a saved account.
  Use the stricter personal profile check to require a credential generation.
- [OAuth](oauth.ts) checks sign-in settings, consent attempts and worker claims.
- [Profiles](profiles.ts) checks selections, revocations, admin blocks and company opt-in.
- [Secret references](secret-reference.ts) checks the prefix and characters of a saved key name.
- [Identifiers](identifiers.ts) shares the checks for digests, scopes and revisions.

## How it connects

The [event registry](../../../tools/records/src/mcp-events.ts) uses these checks when saving and
replaying changes. [Providers](../../../models/providers/README.md) can check a key
name on its own. The [package guide](../README.md) gives an example.

### Business logic

- A returned account identifier must pass the same check as the identifier saved with an
  account.
- The stricter check for personal profiles requires a credential generation.
- Profile records also cover revocations, blocks set by an admin and company opt-in.

## How to run or test it

Run `nice -n 10 npx vitest run tests/events/registry/test/security-rules.test.ts` from the root.
