# Vulnerability report examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Hosted tool images](../../README.md) › [Vulnerabilities in a hosted tool image](../README.md) › Vulnerability report examples

**Approving a hosted tool image**

Prepare controlled scanner replies → **Test faulty and serious reports** → Check rejected publishers stop the scan

An old database or a muddled report could make an unsafe tool look safe. These tests supply
stale or missing database data, conflicting package details and serious findings. A failure
could mean that an unsuitable report is accepted, or that scanning continues after the
publisher has been rejected.

## What it is responsible for

Exercise stale or missing database data, conflicting package details
and reports that include serious findings.

## Main files

[hosted-vulnerabilities.test.ts](hosted-vulnerabilities.test.ts) uses
a controlled clock and process replies. It also checks that a rejected
publisher stops the scanner before it reads the image.

## How it connects

Developers run these examples when changing the scanner check. They use a controlled clock
and prepared replies, so they do not show how a live vulnerability database behaves.

The [scanner](../src/hosted-vulnerabilities.ts) checks a local Grype binary.
The [signed inventory tests](../../inputs/test/README.md) cover the handover
from licence review. Neither set of tests uses a live vulnerability database.

## How to run or test it

Run from the root on Linux.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/vulnerabilities/test
```
