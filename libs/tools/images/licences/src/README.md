# Licence checker

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Hosted tool images](../../README.md) › [Licences in a hosted tool image](../README.md) › Licence checker

**Approving a hosted tool image**

Verify the signed image files → **Compare contents with the review** → Pass the package list onwards

An operator's licence review is only useful if it describes the image that will actually
run. This code reads the signed image without starting the tool, lists its packages and
compares them with the review. The checked image and the review stay separate, so each can
be counted independently.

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

The licence check asks Ops to run Syft, applies the shared Computer policy and hands the
package list to any further check.

The [publisher verifier](../../verification/src/README.md) checks the exact
files before the Python checker applies the
[Computer policy](../../../../../apps/computer/check-licences.py).
See the [package guide](../README.md) for the worker's role.

### Business logic

- Missing files, changed notices and unreviewed packages each cause a refusal.
- Layer contents are read without being extracted, and the candidate tool never runs during
  the check.

## How to run or test it

Run the policy check from the root with Python 3 installed.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/licences/test
```
