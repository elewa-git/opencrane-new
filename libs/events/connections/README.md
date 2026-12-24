# Connection events

A connection gives a tool or model provider a way to use an account. Its
saved records identify the account and refer to credentials held separately.

## What it is responsible for

Share checks for saved connection details. The service that owns a connection
checks whether a caller may use it.

## Main files

[Connection fields](main/README.md) checks how records refer to a secret.
[Account changes](../main/src/connections.ts) describe personal and company connections.

## How it connects

The [Events registry](../main/src/registry.ts) uses the checks when a service
saves or reads a change. The checks run without a connection to the secret store.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/main/test/security-rules.test.ts` at the root.
