# Licence checker

Check the image without running the candidate tool.

## What it is responsible for

Keep the checked copy of the image separate from the operator's package
review. Refuse missing files, notices that have changed and unreviewed packages.

## Main files

[hosted-licences.ts](hosted-licences.ts) checks the signed image, asks
[Ops](../../../../../apps/ops/src/dispatcher/images/checks.ts) to run Syft and passes its inventory to any further check. The
[JSON validator](../../../../protocol/json/README.md) preserves each package
entry when the checker counts the inventory and the review separately.
[hosted-licences.py](hosted-licences.py) reads layer contents without
extracting them and checks the review against the package list.

## How it connects

The [publisher verifier](../../verification/src/README.md) checks the exact
files before the Python checker applies the
[Computer policy](../../../../../apps/computer/check-licences.py).
See the [package guide](../README.md) for the worker's role.

## How to run or test it

Run the policy check from the root with Python 3 installed.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/licences/test
```
