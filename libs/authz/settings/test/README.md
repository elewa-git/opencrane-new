# Permission setting examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Authz](../../README.md) › [Permission service settings](../README.md) › Permission setting examples

**Testing permission settings**

Start with complete binding → **Omit or alter one field** → Confirm expected result

Wrong installation settings could send permission checks to the wrong OpenFGA service or
model. These tests start with a complete set of settings, then leave out or replace one
field at a time. They need no credentials or running services. A failure can reveal that the
settings reader accepts a bad value or no longer returns the intended model.

## What it is responsible for

Require the intended permissions model and reject settings that could send a
request to the wrong service.

## Main files

[The settings tests](permissions.test.ts) use a complete binding, then omit
or replace individual fields.

## How it connects

Call the [reader](../src/permissions.ts) directly. No credentials or live
services are needed.

<details>
<summary>Technical details</summary>

Check service selection without contacting OpenFGA.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run libs/authz/settings/test` at the root.
