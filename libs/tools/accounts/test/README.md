# Tool account test helpers

Check a company sign-in request without making the account available to a tool.

## What it is responsible for

Let the existing credential tests call the private preparation step.
The code that runs in a silo cannot import test helpers.

## Main files

- [company.ts](company.ts) exposes only the company sign-in preparation step for tests.

## How it connects

The [credential tests](../../../models/main/test/connection-custody.test.ts)
check that [preparation](../src/company/company-oauth.ts) refuses a changed
admin, company choice or service. The application has no route for this step.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/main/test/connection-custody.test.ts -t 'company OAuth'`
with the [Models test services](../../../models/main/README.robot.md#run-and-test).
