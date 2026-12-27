# Git comparison helpers

[OpenCrane](../../../README.md) › [Scripts](../../README.md) › [Test setup for repository checks](../README.md) › Git comparison helpers

**Building disposable test repositories**

Prepare temporary folder → **Commit starting files** → Run move checks

Tests that catch altered code moves need unsigned starting commits, clean read ledgers and
exact starting files so commit signing or unrelated history cannot skew the results. These
helpers stage every file inside a temporary folder and provide reference chat, command,
gateway, assistant and permission files. Always pass a fresh temporary folder, because
pointing them at a real project folder would stage unintended files.

## What it is responsible for

Create a commit in a temporary test repository and return its identifier. The helper stages every
file in the directory it receives, so pass only the disposable test repository.
Keep the Server and Admin permission checks tied to the same examples of the original handlers.

## Main files

- [`git-repository.mjs`](git-repository.mjs) uses a test author and disables signing for the temporary commit.
- [`stream-repository.mjs`](stream-repository.mjs) creates a clean read ledger, runs the
  real guard against a fixture revision and removes the temporary checkout.
- [`chat-history.mjs`](chat-history.mjs) runs the [chat transfer checks](../../whole-stream-chat.test.mjs)
  in the temporary repository. Each case supplies its own base and review commit.
- [`command-handlers.mjs`](command-handlers.mjs) pairs the original Welcome and member removal
  commands with their Protocol checks.
- [`gateway-acknowledgement.mjs`](gateway-acknowledgement.mjs) identifies the original
  gateway delivery declarations and the checked import used by the reader.
- [`assistant-readers.mjs`](assistant-readers.mjs) keeps both assistant reads and the
  HTTP handler in their original order. It checks that the grouped permission
  settings contain exactly the original binding and rejects a changed check,
  a second call, a shadowed name or a different import.
- [`permission-handlers.mjs`](permission-handlers.mjs) supplies sample tool handlers and
  the operations that moved to Catalogue.

## How it connects

The [event read tests](../../check-whole-stream-reads.test.mjs) use these helpers to prepare
their files and decide which findings to expect.
[Command tests](../../whole-stream-commands.test.mjs) check the exact reads and validation for
Welcome and member removal. The [permission tests](../../check-permission-moves.test.mjs) also
check the handlers that move from Server to Admin. The
[Routines tests](../../whole-stream-routines.test.mjs) use the same disposable ledger to check
that a move cannot change any read or restore a removed allowance. The
[README tests](../../check-folder-readmes.test.mjs) initialise their own disposable Git
repository instead of using these helpers.

[Dependency repository](dependency-repository.mjs) builds a few small libraries and applies the real
import rules to them. The [dependency tests](../../dependency-graph.test.mjs) and
[website tests](../../dependency-destinations.test.mjs) use it to prove which imports are refused.

See the [test guide](../README.md) for the wider context.

<details>
<summary>Technical details</summary>

A repository check needs a fixed starting commit to tell which files a proposed change affects.

</details>

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- scripts/check-folder-readmes.test.mjs
nice -n 10 npm test -- scripts/check-permission-moves.test.mjs
nice -n 10 npm test -- --maxWorkers=1 scripts/check-whole-stream-reads.test.mjs -t assistant
nice -n 10 npm test -- --maxWorkers=1 scripts/whole-stream-commands.test.mjs
nice -n 10 npm test -- --maxWorkers=1 scripts/whole-stream-chat.test.mjs
nice -n 10 npm test -- --maxWorkers=1 scripts/whole-stream-routines.test.mjs
```
