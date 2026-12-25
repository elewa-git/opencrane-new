# Vulnerability report examples

Check which database and image a scanner result describes.

## What it is responsible for

Exercise stale or missing database data, conflicting package details
and reports that include serious findings.

## Main files

[hosted-vulnerabilities.test.ts](hosted-vulnerabilities.test.ts) uses
a controlled clock and process replies. It also checks that a rejected
publisher stops the scanner before it reads the image.

## How it connects

The [scanner](../src/hosted-vulnerabilities.ts) checks a local Grype binary.
The [signed inventory tests](../../inputs/test/README.md) cover the handover
from licence review. Neither set of tests uses a live vulnerability database.

## How to run or test it

Run from the root on Linux.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/vulnerabilities/test
```
