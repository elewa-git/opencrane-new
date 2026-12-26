# Checking package reports

A vulnerability report must refer to the image under review.

## What it is responsible for

Match the package count, image and platform against the verified inventory.
Keep the database, temporary files and report within the review limits.

## Main files

[hosted-vulnerabilities.ts](hosted-vulnerabilities.ts) checks the local
Grype binary and database. It asks [Ops](../../../../../apps/ops/src/dispatcher/images/checks.ts) to run
the scanner and validates its report.
The inventory must match the image and each finding must name a package.
The [JSON validator](../../../../protocol/json/README.md) checks the
extra findings that would make a report incomplete.

## How it connects

The [licence checker](../../licences/src/README.md) supplies a package
inventory before it removes the temporary image files. The
[image reader](../../inputs/src/checks.ts) checks that the verdict and
receipt agree before returning them to the worker.

## How to run or test it

Run the [report checks](../test/README.md) from the root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/vulnerabilities/test
```
