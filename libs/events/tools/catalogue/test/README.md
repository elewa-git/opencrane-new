# Tool catalogue examples

Check saved records from the first list of tools through review and publication.

## What it is responsible for

Keep examples of the account choices, tool modes and publication formats that
installations have saved. Reject an inspection that lasts more than five
minutes or uses a failure to extend a review. Check the field names, text
limits and defaults in the saved tool review.

## Main files

[Catalogue tests](catalogue.test.ts) compare the earlier and current wire formats.

## How it connects

The examples check [discovery](../src/discovery.ts) and inspection names,
then exercise the [review](../src/review.ts) and
[publication](../src/publication.ts) checks. They use literal records so that
a change to a production constant cannot change the expected result.

## How to run or test it

Run from the repository root. No server or database is needed.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/events/tools/catalogue/test
```
