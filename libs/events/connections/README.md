# Connection events

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Connection events

**Connecting accounts to assistants**

Connect an account → **Check the saved details** → Choose it for a tool

An assistant may need a member's calendar account or a company's model provider to do its
work. The saved record shows which account is meant and points to credentials held
elsewhere. These shared checks keep those details consistent whenever a service saves or
reads a change.

## What it is responsible for

Share checks for saved connection details. The service that owns a connection
checks whether a caller may use it.

## Main files

- [Account changes](main/src/accounts.ts) describe who owns each account and its revision.
- [Profile choices](main/src/profiles.ts) identify the account a member wants to use.
- [OAuth records](main/src/oauth.ts) track sign-in settings and attempts to renew access.
- [Secret references](main/src/secret-reference.ts) check the names of stored credentials.

## How it connects

The [Events registry](../main/src/registry.ts) uses the checks when a service
saves or reads a change. The checks run without a connection to the secret store.

### Business logic

- Each account change identifies the account's owner and its revision.

## How to run or test it

Run `nice -n 10 npx vitest run tests/events/registry/test/security-rules.test.ts` at the root.
