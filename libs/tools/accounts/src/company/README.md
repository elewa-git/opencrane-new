# Company accounts

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [Source](../README.md) › Company accounts

**Running a routine with a company account**

Administrator allows company accounts → **Check the saved profile and credential** → Continue to the other checks

A routine may need an account that belongs to the organisation, and its credential could
change after it was verified. This code records an administrator's choice for this
installation and checks that the saved profile still matches the credential. Automatic
scheduling is still disabled.

## What it is responsible for

Save an admin’s choice for the current installation of a service.
Check the current saved profile against its credential before the routine starts.

## Main files

- [company-opt-in.ts](company-opt-in.ts) saves a choice after checking the admin’s current access.
- [company-profile-reader.ts](company-profile-reader.ts) refuses a missing or changed credential.
- [company-oauth.ts](company-oauth.ts) prepares sign-in only in the custody tests.
  Preparing the request does not connect or activate a company account.

## How it connects

The [write route](../../../../../apps/server/src/integrations/company/company-opt-in-write.ts) supplies
the signed-in member. [Models](../../../../models/main/src/company-opt-in-fold.ts) checks
which choice applies after a service is reinstalled.
[Server](../../../../../apps/server/src/routines/restrictions/routine-company-preflight.ts) supplies the
credential reader from [Secrets](../../../../secrets/README.md).
[Models](../../../../models/main/src/company-bearer.ts) reads the account history.

### Business logic

```mermaid
flowchart TD
  decision{"Does the credential still match?"} -->|Yes| yesPath["Continue to the routine's other checks"]
  decision -->|No| noPath["Refuse the profile"]
```

- The administrator's current access is checked before a choice is saved for an
  installation.
- A missing or changed credential stops the routine from using the account.
- Company sign-in preparation runs only in the custody tests and does not connect or
  activate an account.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/main/test/company-profile-reader.test.ts`
from the repository root.
Run `nice -n 10 npx vitest run libs/models/main/test/company-opt-in.test.ts`
to check the [admin command](../../README.robot.md#company-account-choice).
