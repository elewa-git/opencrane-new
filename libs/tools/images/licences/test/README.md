# Licence policy examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Hosted tool images](../../README.md) › [Licences in a hosted tool image](../README.md) › Licence policy examples

**Approving a hosted tool image**

Build a small example image → **Change a file, notice or package** → Check that the review is refused

Each licence review belongs to one image, so borrowing a review from another image must
fail. These examples build a small image and its matching review, then change a file, notice
or package to trigger each reason for refusal. A failing test could mean that an unreviewed
tool can pass, or that the policy no longer loads outside the repository folder.

## What it is responsible for

Check that the local policy still loads outside the repository directory
and refuses a review for another manifest.

## Main files

[hosted-licence-policy.test.ts](hosted-licence-policy.test.ts) starts the
Python checker with the temporary directory used for the image.
[hosted-licence-fixture.py](hosted-licence-fixture.py) constructs a small image
and the matching review in memory. It can change a file, notice or package
to exercise each reason for refusal.

## How it connects

Developers use these examples when changing the licence checker, and separate inventory
examples cover a real Syft scan.

The [checker](../src/hosted-licences.py) loads the shared Computer policy.
The [inventory examples](../../inputs/test/README.md) also cover a real Syft scan.

<details>
<summary>Technical details</summary>

An unrelated image must never pass by presenting another image's review.

</details>

## How to run or test it

Run from the root with Python 3 installed.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/licences/test
```
