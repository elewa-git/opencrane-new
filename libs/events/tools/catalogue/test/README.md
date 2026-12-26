# Tool catalogue examples

Check the records that replay reads after a tool server has been reviewed or published.

## What it is responsible for

Keep examples of the account choices, tool modes and publication formats that
installations have saved. Include invalid choices so a wider schema cannot
silently accept them.

## Main files

[Catalogue tests](catalogue.test.ts) compare the earlier and current wire formats.

## How it connects

The examples pass through the [review](../src/review.ts) and
[publication](../src/publication.ts) checks. They use literal records so that
a change to a production constant cannot change the expected result.

## How to run or test it

Run from the repository root. No server or database is needed.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/events/tools/catalogue/test
```
