# Git comparison helpers

A repository check needs a fixed starting commit to tell which files a proposed change affects.

## What it is responsible for

Create a commit in a temporary test repository and return its identifier. The helper stages every
file in the directory it receives, so pass only the disposable test repository.

## Main files

- [`git-repository.mjs`](git-repository.mjs) uses a test author and disables signing for the temporary commit.

## How it connects

The [README tests](../../check-folder-readmes.test.mjs) and [event read
tests](../../check-whole-stream-reads.test.mjs) prepare the files and decide which findings to
expect.

See the [test guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- scripts/check-folder-readmes.test.mjs
```
