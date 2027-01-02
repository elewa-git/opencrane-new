# Saved list links

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Conversation messages](../../README.md) › [Conversation lists](../README.md) › Saved list links

**Finding a saved conversation**

Prepare example links → **Compare their exact words** → Check searches and changes

A saved link should keep opening the right conversations after the code changes. These
examples compare the names for recent and archived lists with the exact words used in links.
A failure could mean that an old link stops working, a search accepts bad limits or a change
accepts the wrong fields.

## What it is responsible for

Compare the names in Protocol with the exact words used in a link.

## Main files

[Section examples](conversation-section.test.ts) keep the two link values independent.
[Query examples](conversation-list-query.test.ts) check defaults, limits, rejected fields
and how each section matches an archive choice. They also pin the command
names and check the joins, positions and fields accepted for a change.

## How it connects

Developers run the examples through the same public package that Web uses.

These examples import the [section module](../src/conversation-section.types.ts)
through the same package path as Web.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
