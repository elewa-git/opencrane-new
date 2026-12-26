# Permission setting examples

Check service selection without contacting OpenFGA.

## What it is responsible for

Require the intended permissions model and reject settings that could send a
request to the wrong service.

## Main files

[The settings tests](permissions.test.ts) use a complete binding, then omit
or replace individual fields.

## How it connects

Call the [reader](../src/permissions.ts) directly. No credentials or live
services are needed.

## How to run or test it

Run `nice -n 10 npx vitest run libs/authz/settings/test` at the root.
