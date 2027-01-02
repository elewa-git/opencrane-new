# Tool catalogue examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Tool events](../../README.md) › [Tool catalogue records](../README.md) › Tool catalogue examples

**Adding a tool server to an organisation**

Take a saved tool list → **Compare it with known examples** → Confirm both formats remain readable

Installations already hold saved tool lists, reviews and publications in earlier and current
formats. These examples check that both formats can still be read. A failure could mean that
an existing record has become unreadable, or that an inspection longer than five minutes is
being accepted.

## What it is responsible for

Keep examples of the account choices, tool modes and publication formats that
installations have saved. Reject an inspection that lasts more than five
minutes or uses a failure to extend a review. Check the field names, text
limits and defaults in the saved tool review.

## Main files

[Catalogue tests](catalogue.test.ts) compare the earlier and current wire formats.

## How it connects

Maintainers run these examples when the catalogue checks change, and the fixed sample
records reveal an accidental change to a stored name, limit or default.

The examples check [discovery](../src/discovery.ts) and inspection names,
then exercise the [review](../src/review.ts) and
[publication](../src/publication.ts) checks. They use literal records so that
a change to a production constant cannot change the expected result.

## How to run or test it

Run from the repository root. No server or database is needed.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/events/tools/catalogue/test
```
