# Company accounts

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Integrations](../README.md) › Company accounts

**Setting up a tool for an organisation**

Admin registers a tool → **Allow a company account** → Grant access separately

Some organisations want to allow a shared company account for a tool. An administrator
records that choice here for one registered tool. Allowing the account gives nobody access
to the tool.

## What it is responsible for

Check the signed-in administrator and the request before returning or
changing the choice. Enabling a company account grants no access to a tool.

## Main files

- [Read the choice](company-opt-in-read.ts) loads the registration and saved
  choices before checking current membership. It checks membership even when
  loading either history fails.
- [Save the choice](company-opt-in-write.ts) checks the site, server ID and
  request fields before asking Tools to save a change.

## How it connects

The integration routes identify the administrator and organisation, then Tools checks the
registration and saves the choice for later reads.

The [integration routes](../routes.ts) provide the member and silo.
[Tools](../../../../../libs/tools/accounts/src/company/README.md) checks the
registration and saves an event. Server uses the same history on the next
read. These routes never send a credential to a tool.

### Business logic

- Replacing the tool server invalidates a choice made for its older registration.
- Current membership is checked even when loading the saved history fails.

## How to run or test it

With the [Server test services](../../../README.md) running, check changes,
stale membership and replay from the repository root.

```sh
nice -n 10 npx vitest run apps/server/test/routines/delivery/company-opt-in-{read,write}.test.ts
```
