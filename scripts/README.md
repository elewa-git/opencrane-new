# Repository checks and maintenance

These scripts check changes before they reach a shared branch and collect evidence from repeatable
test runs.

## What it is responsible for

Use `npm run lint:readmes` to check folder guides. Run `npm run lint:jsdoc` to find new or
changed named functions that lack a description outside tests. Use `npm run audit:functions`
to count anonymous callbacks and review possible duplicates across files. Run the dependency
checks when moving a responsibility between packages.

## Main files

- [`check-architecture-overview.mjs`](check-architecture-overview.mjs) checks diagram sizes,
  paths and event names in the [architecture overview](../docs/architecture/overview.md).
  List participants without Mermaid `box` groups because their colour check needs a browser.
- [`check-folder-readmes.mjs`](check-folder-readmes.mjs) checks the documentation rules.
- [`check-jsdoc.mjs`](check-jsdoc.mjs) checks which functions have a purpose in JSDoc.
- [`check-dependency-baseline.mjs`](check-dependency-baseline.mjs) checks the recorded exceptions to dependency rules.
- [ci](ci/README.md) contains the continuous integration runners and test selection.
- [private-memory-qualification](private-memory-qualification/README.md) collects evidence for the private memory checks.
- [support](support/README.md) prepares a real upload scanner for tests.
- [test](test/README.md) contains shared test helpers for repository checks.

## How it connects

The [root package](../package.json) exposes these checks as npm commands. The
[libraries](../libs/README.md) own the product behaviour that the checks exercise.

See the [OpenCrane guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run check:overview
nice -n 10 npm run lint:readmes
nice -n 10 npm run lint:jsdoc
nice -n 10 npm run audit:functions
```
