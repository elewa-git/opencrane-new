# Saved list links

Keep links to recent and archived conversations readable after a code change.

## What it is responsible for

Compare the names in Protocol with the exact words used in a link.

## Main files

[Section examples](conversation-section.test.ts) keep the two link values independent.
[Query examples](conversation-list-query.test.ts) check defaults, limits, rejected fields
and how each section matches an archive choice. They also pin the command
names and check the joins, positions and fields accepted for a change.

## How it connects

These examples import the [section module](../src/conversation-section.types.ts)
through the same package path as Web.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
