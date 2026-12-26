# Test setup for repository checks

Some checks compare a proposed change with an earlier commit. Their tests need a small repository
with a known history.

## What it is responsible for

Share setup for temporary repositories and the original permission handlers. Keep
each example change and expected finding in the test beside the checker.

## Main files

- [support](support/README.md) creates the starting commit and supplies sample tool handlers.

## How it connects

The [README checks](../check-folder-readmes.test.mjs) and [event read
checks](../check-whole-stream-reads.test.mjs) use the same setup.
[Command checks](../whole-stream-commands.test.mjs) use the same read ledger to test
exact transfers of the Welcome and member removal handlers. The [scanner
helpers](../support/README.md) serve a separate integration test.

See the [scripts guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- scripts/check-folder-readmes.test.mjs scripts/check-whole-stream-reads.test.mjs
nice -n 10 npm test -- --maxWorkers=1 scripts/whole-stream-commands.test.mjs
```
