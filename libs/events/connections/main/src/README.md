# Connection records

Check the details saved when a member connects an account or selects one for a tool.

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

The [event registry](../../../main/src/mcp-events.ts) uses these checks when saving and
replaying changes. [Providers](../../../models/providers/README.md) can check a key
name on its own. The [package guide](../README.md) gives an example.

## How to run or test it

Run `nice -n 10 npx vitest run tests/events/registry/test/security-rules.test.ts` from the root.
