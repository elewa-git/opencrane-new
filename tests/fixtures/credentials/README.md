# Credential test fixtures

## What it is responsible for

Keep member, provider and saved account identifiers distinct within each
credential test suite.

## Main files

The [counter](src/runtime.ts) assigns the next number when a test starts setting up
a new account or preparing a private copy.

## How it connects

The custody tests use a shared test installation. Distinct names keep older
access changes out of later checks.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/models/main/test/connection-custody.test.ts`
with the local test services.
