# Connection events

A connection gives a tool or model provider a way to use an account. Its
saved records identify the account and refer to credentials held separately.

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

## How to run or test it

Run `nice -n 10 npx vitest run tests/events/registry/test/security-rules.test.ts` at the root.
