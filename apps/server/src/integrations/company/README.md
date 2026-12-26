# Company accounts

An administrator chooses whether an organisation allows a company account
for a registered tool. The choice belongs to that registration. Replacing
the server invalidates a choice saved against an older registration.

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

The [integration routes](../routes.ts) provide the member and silo.
[Tools](../../../../../libs/tools/accounts/src/company/README.md) checks the
registration and saves an event. Server uses the same history on the next
read. These routes never send a credential to a tool.

## How to run or test it

With the [Server test services](../../../README.md) running, check changes,
stale membership and replay from the repository root.

```sh
nice -n 10 npx vitest run apps/server/test/routines/delivery/company-opt-in-{read,write}.test.ts
```
