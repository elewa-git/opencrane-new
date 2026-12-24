# Licence policy examples

An unrelated image must never pass by presenting another image's review.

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

The [checker](../src/hosted-licences.py) loads the shared Computer policy.
The [inventory examples](../../inputs/test/README.md) also cover a real Syft scan.

## How to run or test it

Run from the root with Python 3 installed.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/licences/test
```
