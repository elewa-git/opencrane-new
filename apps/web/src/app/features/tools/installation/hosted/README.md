# Submit a hosted package

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Tools](../../README.md) › [Add an integration](../README.md) › Submit a hosted package

**Making an app available to assistants**

Choose a hosted package → **Submit an exact version for checks** → Review the dated results

Some tools come as software packages that must be checked before they can run. This form
lets an admin submit one exact version, its platform and the destination it may contact. The
dated results then appear on the same page.

## What it is responsible for

Collect the package, platform and permitted destination. Show the dated
results and return focus to the image field when choosing another version.

## Main files

[The component](hosted-install.component.ts) handles submission and keyboard focus.
[The template](hosted-install.component.html) shows the form and check results.

## How it connects

The package store checks the draft and follows the saved request, while the setup page keeps
the source fixed.

The [package store](../../../../../../state/tools/installation/hosted-install.store.ts)
checks the draft and follows the saved request. [Setup](../setup/README.md)
keeps the source fixed while a submission is being checked.

### Business logic

- The source cannot be changed while a submission is being checked.
- Package discovery is currently unavailable, so passing the checks does not allow the admin
  to continue.

## How to run or test it

Run the [package tests](hosted-install.component.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/tools/installation/hosted/*.spec.ts'
```
