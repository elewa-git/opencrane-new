# Checking package reports

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Hosted tool images](../../README.md) › [Vulnerabilities in a hosted tool image](../README.md) › Checking package reports

**Approving a hosted tool image**

Receive the verified package list → **Scan and validate the report** → Compare the verdict and receipt

A vulnerability report about a different image says nothing about the tool under review.
This code runs a local scan and matches the report's package count, image and platform with
the verified package list. It also keeps the database, temporary files and report within the
review limits.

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

The licence checker supplies the package list, and the image reader confirms that the
verdict and receipt agree before the worker sees them.

The [licence checker](../../licences/src/README.md) supplies a package
inventory before it removes the temporary image files. The
[image reader](../../inputs/src/checks.ts) checks that the verdict and
receipt agree before returning them to the worker.

### Business logic

```mermaid
flowchart TD
  decision{"Does the report match this image?"} -->|Yes| yesPath["Assess its findings"]
  decision -->|No| noPath["Report cannot qualify the tool"]
```

- Every finding must name a package, and the package list must match the image.

## How to run or test it

Run the [report checks](../test/README.md) from the root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/vulnerabilities/test
```
