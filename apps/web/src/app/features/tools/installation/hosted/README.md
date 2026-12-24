# Submit a hosted package

An admin can submit an exact image version for checks before it can run.

## What it is responsible for

Collect the package, platform and permitted destination. Show the dated
results and return focus to the image field when choosing another version.

## Main files

[The component](hosted-install.component.ts) handles submission and keyboard focus.
[The template](hosted-install.component.html) shows the form and check results.

## How it connects

The [package store](../../../../../../state/tools/installation/hosted-install.store.ts)
checks the draft and follows the saved request. [Setup](../setup/README.md)
keeps the source fixed while a submission is being checked.

## How to run or test it

Run the [package tests](hosted-install.component.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/tools/installation/hosted/*.spec.ts'
```
