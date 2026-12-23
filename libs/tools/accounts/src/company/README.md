# Company accounts

A routine can use a company account only while the verified credential still matches.

## What it is responsible for

Check the current saved profile against its credential before the routine starts.

## Main files

- [company-profile-reader.ts](company-profile-reader.ts) refuses a missing or changed credential.

## How it connects

[Server](../../../../../apps/server/src/routine-company-preflight.ts) supplies the
credential reader from [Secrets](../../../../secrets/README.md).
[Models](../../../../models/main/src/company-bearer.ts) reads the account history.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/main/test/company-profile-reader.test.ts`
from the repository root.
